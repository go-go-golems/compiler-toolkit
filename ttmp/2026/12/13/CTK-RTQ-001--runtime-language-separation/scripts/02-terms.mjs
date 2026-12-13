// Compare the two ways of expressing exactly the same closed term graph. This is a
// deliberately bounded mover for this fixture, with a negative control for root repair.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import { GC_ROOT, keepGcRoots, mid, verifyMid } from '@go-go-golems/ctk-mid';
import { buildRuntime, buildHost, compileToSo } from '@go-go-golems/ctk-run/native';
import { checkWithCatalog } from '../../../../../../apps/js/src/rtq/check.ts';
import { parse } from '../../../../../../apps/js/src/rtq/syntax.ts';
import { RuntimeModule } from '../../../../../../apps/js/src/rtq/module.ts';
import { lower } from '../../../../../../apps/js/src/rtq/lower.ts';
import { TAGGINGS } from '../../../../../../apps/js/src/rtq/representation.ts';
import { GLOBAL } from '../../../../../../apps/js/src/rtq/globals.ts';

const source = readFileSync(new URL('02-terms.rtq', import.meta.url), 'utf8');
const slot = 8; // keepGcRoots reserves one eight-byte slot per live term.
const heap = 2 * slot; // slot zero is unused, slot one is the root stack.
const global = value => ({ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value }] });

function build(route, width, mark) {
  const word = 'i' + width, bytes = width / 8;
  const cell = 3 * bytes; // one header and two terms
  const delta = 3 * cell; // space for precisely three allocations
  const direct = route === 'mid';
  const top = direct ? 0 : GLOBAL.top;
  const sp = direct ? 1 : GLOBAL.root_sp;
  const limit = direct ? 2 : GLOBAL.root_limit;
  const m = direct ? mid.program({ globals: [heap, slot, heap].map(global), mems: [{ limits: { min: 1, max: 1 } }] })
    : new RuntimeModule(TAGGINGS[word], { pages: 1, start: heap });
  const i = (b, x) => b['i32.const'](x);
  const w = (b, x) => b[word + '.const'](width === 32 ? x : BigInt(x));
  const addr = (b, p) => b['i32.sub'](width === 32 ? p : b['i32.wrap_i64'](p), i(b, 1));
  const load = (b, base, n) => b[word + '.load'](base, { offset: n * bytes, align: Math.log2(bytes) });
  const store = (b, base, n, val) => b[word + '.store'](base, val, { offset: n * bytes, align: Math.log2(bytes) });
  const alloc = (b, header, first, second) => {
    const a = b['global.get']({ global: top, ty: 'i32' });
    b['global.set'](b['i32.add'](a, i(b, cell)), { global: top });
    store(b, a, 0, w(b, header));
    store(b, a, 1, first);
    store(b, a, 2, second);
    const tagged = b['i32.add'](a, i(b, 1));
    const result = width === 32 ? tagged : b['i64.extend_i32_u'](tagged);
    if (mark) GC_ROOT.set(result, true);
    return result;
  };
  const first = (b, p) => load(b, addr(b, p), 1);
  const move = m.declare('Move', [], []);
  m.define(move, b => {
    // Follow the lone root. Only the tuple and list are live. The third cell is garbage.
    const root = i(b, slot);
    const oldTuple = load(b, root, 0);
    const relocated = p => b[word + '.add'](p, w(b, delta));
    const copy = p => {
      const src = addr(b, p), dest = addr(b, relocated(p));
      for (const n of [0, 1, 2]) store(b, dest, n, load(b, src, n));
      return dest;
    };
    // The unmarked twin reaches a trap on a missing root instead of reading address zero.
    const missing = b.block('missing'), live = b.block('live');
    b.br(b[word + '.eqz'](oldTuple), missing.to(), live.to());
    b.at(missing);
    b.unreachable();
    b.at(live);
    const tuple = copy(oldTuple);
    const list = load(b, tuple, 1);
    copy(list);
    store(b, tuple, 1, relocated(list));
    store(b, root, 0, relocated(oldTuple));
    for (let n = 0; n < 9; n++) store(b, i(b, heap), n, w(b, 0));
    b.ret();
  });
  const moveNow = b => { b.call({ func: move, ty: '' }); };
  if (!direct) {
    const externs = new Map([
      ['Cons', (rt, [head, tail]) => alloc(rt.b, 1, head, tail)],
      ['Tuple', (rt, [x, y]) => alloc(rt.b, 2, x, y)],
      ['First', (rt, [p]) => first(rt.b, p)],
      ['MoveNow', rt => moveNow(rt.b)],
    ]);
    const file = parse('terms.rtq', source.replaceAll('TERM', 'uint' + width));
    lower(checkWithCatalog([file], { externs, maps: new Map(), assignmentError: () => undefined }), m);
  } else {
    m.define(m.declare('Probe', [word], [word]), (b, head) => {
      const list = alloc(b, 1, head, w(b, 3));
      const tuple = alloc(b, 2, list, w(b, 6));
      alloc(b, 1, w(b, 2), w(b, 3));
      moveNow(b);
      b.ret(first(b, first(b, tuple)));
    });
    m.define(m.declare('Kind', [word], ['i32']), (b, x) => {
      const eq = (v, y) => b[word + '.eq'](v, w(b, y));
      const tag = b[word + '.and'](x, w(b, 3));
      b.ret(b.select(i(b, 1), b.select(i(b, 2), b.select(i(b, 3), b.select(i(b, 4), i(b, 5), eq(tag, 2)), eq(tag, 0)), eq(x, 3)), eq(x, 2)));
    });
    for (const name of ['Probe', 'Kind']) m.exportFunction(name, m.index(name));
  }
  const program = m.finish();
  // Fix up the JS runtime's otherwise unused root globals for this two-cell graph.
  program.module.globals[sp] = global(slot);
  program.module.globals[limit] = global(heap);
  const stats = keepGcRoots(program.ir, { mode: 'precise', collectors: ['Move'], rootStack: { sp, limit } });
  program.ir.apply(tk.std.verifySSA);
  program.ir.apply(verifyMid);
  return { program, stats, cell };
}

const dir = mkdtempSync(join(tmpdir(), 'ctk-rtq-'));
try {
  buildRuntime(dir);
  const host = buildHost(dir);
  for (const route of ['mid', 'rtq']) for (const width of [32, 64]) for (const marked of [true, false]) {
    const { program, stats, cell } = build(route, width, marked);
    assert.equal(stats.reloads, marked ? 1 : 0);
    const so = join(dir, route + width + marked + '.so');
    const compiled = compileToSo(program, so, dir);
    const invoke = (name, x) => 'invoke 0 x' + Buffer.from(name).toString('hex') + ' ' + x.toString(16);
    const lines = ['instantiate 0 ' + so, ...[2, 3, 42 << 2, 6, 17].map(x => invoke('Kind', x)), invoke('Probe', 42 << 2)];
    const results = execFileSync(host, { input: lines.join('\n') + '\n', encoding: 'utf8' }).trim().split('\n');
    console.log(JSON.stringify({ route, width, marked, allocated: cell * 3, stats, globals: program.module.globals.length,
      asmChars: compiled.asm.length, results, peakKiB: process.resourceUsage().maxRSS }));
    assert.deepEqual(results.slice(0, 6), ['ok', 'ok 1', 'ok 2', 'ok 3', 'ok 4', 'ok 5']);
    if (marked) assert.equal(results[6], 'ok a8');
    else assert.match(results[6], /^trap/);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
