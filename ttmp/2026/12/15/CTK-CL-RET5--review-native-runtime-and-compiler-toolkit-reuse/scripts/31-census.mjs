// Real clients and real source files. Keep logical homes distinct from the
// scratch array, shared by all functions in one linked unit.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { collect } from './30-observe.mjs';

const { compiler, decode } = await import('@go-go-golems/ctk-scheme');
const { tk } = await import('@go-go-golems/compiler-toolkit');
const { trialHomes, ROOT_SLOT_BYTES } = await import('@go-go-golems/ctk-mid');
const { bytecodeCompiler, native, printer, reader, World } = await import('@go-go-golems/ctk-common-lisp');
const { nativeWindow } = await import('@go-go-golems/ctk-run/window');
const { instantiateWeb } = await import('@go-go-golems/ctk-run/web');
const { KernelSession } = await import('../../../../../../apps/common-lisp/src/world/session.ts');
const { sources } = await import('../../../../../../apps/common-lisp/src/world/library-sources.ts');

const report = record => console.log(JSON.stringify(record));
const bytes = BigInt64Array.BYTES_PER_ELEMENT;
export const inputs = { scheme: [], lisp: [] };
const max = nums => Math.max(0, ...nums);

function counters() {
  return { functions: 0, groups: 0, distinctGroups: 0, ordinalConflicts: 0,
    naive: 0, greedy: 0, positions: 0, installed: 0, improved: 0, peak: 0, peakHome: 0 };
}
function analyze(total, raw, current, scale = 1) {
  const groups = [...new Set(raw)];
  const ordinal = new Map(), home = trialHomes(groups);
  let stable = true;
  for (const group of groups) {
    const seen = new Set();
    for (const [i, x] of group.entries()) {
      if (ordinal.has(x) && ordinal.get(x) !== i) stable = false;
      ordinal.set(x, i);
      assert(current.has(x) && home.has(x));
      assert(!seen.has(current.get(x)), 'installed collision');
      seen.add(current.get(x));
    }
    assert.equal(new Set(group.map(x => home.get(x))).size, group.length);
  }
  assert.equal(current.size, ordinal.size);
  const full = scale * ordinal.size;
  const greedy = scale * (max([...home.values()]) + Number(home.size !== 0));
  const installed = scale * new Set(current.values()).size;
  total.functions++;
  total.groups += raw.length;
  total.distinctGroups += groups.length;
  total.ordinalConflicts += Number(!stable);
  total.naive += full;
  total.greedy += greedy;
  total.installed += installed;
  total.positions += scale * max(groups.map(g => g.length));
  total.improved += Number(greedy < full);
  total.peak = Math.max(total.peak, full);
  total.peakHome = Math.max(total.peakHome, greedy);
  return { full, greedy, installed };
}

function scheme() {
  // Same answers as scheme.test.ts, data.test.ts and numbers.test.ts.
  const answers = [-32664, 42, 42, 2, 42, 1, true, true, 42, true, 42, 42, true];
  const names = readdirSync('apps/scheme/examples').filter(n => n.endsWith('.scm')).sort();
  assert.equal(names.length, answers.length);
  const totals = { direct: counters(), checked: counters() };
  for (const [i, file] of names.entries()) {
    const graph = compiler(readFileSync('apps/scheme/examples/' + file, 'utf8'), { file });
    for (const route of Object.keys(totals)) {
      const { result, batches } = collect(() => graph.get(route));
      const { exports } = instantiateWeb(result.wasm());
      assert.equal(decode(exports.main(), new DataView(exports.memory.buffer)), answers[i], file);
      assert(batches.length > 0);
      for (const { groups, assignment } of batches) {
        inputs.scheme.push(groups);
        const { greedy, installed } = analyze(totals[route], groups, assignment, ROOT_SLOT_BYTES);
        assert.equal(installed, greedy);
      }
      report({ file, route, functions: batches.length, checksum: answers[i] });
    }
  }
  for (const [route, total] of Object.entries(totals)) report({ route, ...total });
}

function lisp() {
  const session = new KernelSession(), out = printer(session.world);
  const tally = new Map();
  function region(group) {
    const key = group;
    if (!tally.has(key)) tally.set(key, { ...counters(), units: 0, reserved: 0, projected: 0,
      actual: 0, requests: 0, invocations: 0, inputs: 0, outputs: 0, maxFrame: 0, maxCandidate: 0 });
    const total = tally.get(key);
    let widths;
    function after(e) {
      if (e.kind !== 'stage' || e.name !== 'sites') return;
      const projected = [], reserved = [];
      widths = [];
      for (const { points, layout } of e.result.functions) {
        const groups = [...points.values()].map(p => p.active);
        // Every regular transition a leaf can follow preserves its active
        // prefix. Only a machine service can discard an identity.
        for (const p of points.values()) if (p.effect !== 'service') for (const pc of p.normal) {
          const next = points.get(pc).active;
          assert.deepEqual(next.slice(0, p.active.length), p.active);
        }
        inputs.lisp.push(groups);
        const { full, greedy, installed } = analyze(total, groups, layout.locals, 2 * bytes);
        const rest = bytes * layout.words - installed;
        widths.push(layout.words);
        projected.push(rest + greedy);
        reserved.push(rest + full);
      }
      total.units++;
      total.reserved += max(reserved);
      total.projected += max(projected);
      total.maxFrame = Math.max(total.maxFrame, max(reserved));
      total.maxCandidate = Math.max(total.maxCandidate, max(projected));
    }
    const backend = native((p, sizes) => {
      assert.deepEqual(sizes, widths);
      total.actual += max(sizes) * bytes;
      const target = nativeWindow(p, sizes);
      return { ...target, invoke(i, frame) {
        assert.equal(frame.length, max(sizes));
        total.invocations++;
        target.invoke(i, frame);
      } };
    }).observe(e => {
      total.requests++;
      total.inputs += e.wordsIn * bytes;
      total.outputs += e.wordsOut * bytes;
    });
    return (source, file) => tk.instrument({ after }, () =>
      session.use(backend).load(session.compile(source, file)));
  }
  try {
    const library = region('library');
    for (const { text, file } of sources) library(text, file);
    const example = region('examples');
    for (const [name, suffix, ...answer] of [
      ['bindings', '(main 3)', '42', 'NIL', '10', '11', '4'],
      ['counter', '', '16', '5'], ['macro-counter', '', '11', '16'],
      ['pairs', '(main 9)', '9', '3', 'T', 'T', 'NIL'], ['text', '(main 4)', '6', '90', '4', 'T', 'NIL'],
    ]) {
      const file = 'apps/common-lisp/examples/' + name + '.lisp';
      assert.deepEqual(example(readFileSync(file, 'utf8') + '\n' + suffix, file).map(w => out.print(w)), answer);
      report({ file, checksum: answer });
    }
    const file = 'ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp';
    region('workloads')(readFileSync(file, 'utf8'), file);
    session.use();
    // Even and odd iterations, independently checked by CL-016.
    const checks = { numeric: 6, counter: 11, visitor: 33, parser: 97,
      wide: 1, escaped: 1, bytes: 509, defaults: 8 };
    for (const [name, value] of Object.entries(checks)) {
      const [w] = session.evaluate('(' + name + '-batch 2)');
      assert.equal(session.world.heap.integerValue(w), BigInt(value));
    }
    report({ file, checksum: checks });
    for (const [scope, total] of tally) {
      assert(total.requests && total.invocations);
      report({ scope, ...total });
    }
  } finally { session.close(); }
}

report({ arch: process.arch, node: process.version, placementAndTrafficUnits: 'bytes' });
function shifted() {
  const w = new World(), input = reader(w, '(progn (let ((a 1)) a) (let ((b 20) (c 22)) (+ b c)))');
  try {
    const graph = native(nativeWindow).extend(bytecodeCompiler(w, input.read()), w);
    const code = graph.get('bytecode').functions[0].instructions;
    const [a, bc] = code.filter(op => op.op === 'bind');
    const old = bc.ids[1], fresh = a.ids[0];
    bc.ids[1] = fresh;
    for (const op of code) if (op.op === 'read' && op.id === old) op.id = fresh;
    const fn = graph.get('sites').functions[0];
    graph.get('mid');
    const tally = counters(), active = [...fn.points.values()].map(p => p.active);
    analyze(tally, active, fn.layout.locals);
    assert.equal(tally.ordinalConflicts, 1);
    report({ shifted: [...new Set(active)], actualBytecodeAccepted: true });
  } finally { input.close(); }
}
shifted();
lisp();
scheme();
