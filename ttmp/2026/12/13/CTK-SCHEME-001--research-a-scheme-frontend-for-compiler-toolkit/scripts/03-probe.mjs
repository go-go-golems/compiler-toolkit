// Compile the closed, exact-integer Scheme fixture. The two lowering choices
// differ only at procedure boundaries. This script is never a general evaluator.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import { instantiate } from '@go-go-golems/ctk-run';
import { buildHost, compileNative } from '@go-go-golems/ctk-run/native';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';

const run = (cmd, args, input) => execFileSync(cmd, args, { encoding: 'utf8', input }).trim();
const source = readFileSync(new URL('./01-mutual.scm', import.meta.url), 'utf8');
const reader = new URL('./02-reader.rkt', import.meta.url);
const defs = JSON.parse(run('racket', [reader.pathname], source));
const group = defs.slice(0, 2);
const wrapper = defs[2];
assert.deepEqual(defs.map(([, sig]) => sig[0]), ['left', 'right', 'answer']);
const integer = x => Number.isInteger(x) && (x | 0) === x;
const ops = new Map([['+', 'i32.add'], ['-', 'i32.sub'], ['=', 'i32.eq']]);

function lower(strategy) {
  const fused = strategy === 'blocks';
  const p = mid.program();
  const declarations = fused ? [group[0], wrapper] : defs;
  for (const [kind, [name, ...formals]] of declarations) {
    assert.equal(kind, 'define');
    const id = p.declare(name, formals.map(() => 'i32'), ['i32']);
    p.exportFunction(name, id);
  }
  for (const [, [name, ...formals], body] of declarations) {
    p.define(p.index(name), (b, ...params) => {
      const c = new MidControl(b);
      const labels = new Map();
      const literal = n => b['i32.const'](n);
      function emit(vars, inputs, expr) {
        const env = new Map(vars.map((v, i) => [v, inputs[i]]));
        function value(e) {
          if (integer(e)) return literal(e);
          if (env.has(e)) return env.get(e);
          if (!Array.isArray(e)) throw Error('unknown operand ' + e);
          const [op, ...operands] = e;
          const args = operands.map(value);
          if (ops.has(op)) {
            assert.equal(args.length, 2);
            return b[ops.get(op)](...args);
          }
          // The only nested application in this fixture is in answer.
          assert.equal(op, 'left');
          return b.call(...args, { func: p.index(op), ty: 'i32' });
        }
        function tail(e) {
          if (Array.isArray(e) && e[0] === 'if') {
            const yes = c.label('base'), no = c.label('step');
            c.branch(value(e[1]), yes, no);
            c.bind(yes);
            tail(e[2]);
            c.bind(no);
            tail(e[3]);
          } else if (Array.isArray(e) && group.some(([, [n]]) => n === e[0])) {
            const args = e.slice(1).map(value);
            if (fused) c.goto(labels.get(e[0]), ...args);
            else {
              b['tail.call'](...args, { func: p.index(e[0]) });
              c.ret(literal(0)); // Matches apps/wasm/src/translate.ts for return_call.
            }
          } else c.ret(value(e));
        }
        tail(expr);
      }
      if (fused && name === 'left') {
        for (const [, [n, ...vs]] of group) labels.set(n, c.label(n, vs.map(() => 'i32')));
        c.goto(labels.get(name), ...params);
        for (const [, [n, ...vs], e] of group) emit(vs, c.bind(labels.get(n)), e);
      } else emit(formals, params, body);
    });
  }
  const program = p.finish();
  program.ir.apply(tk.std.verifySSA);
  program.ir.apply(verifyMid);
  return program;
}

console.log(JSON.stringify({ toolkitChecks: tk.checks() }));
const vectors = [0, 1, 2, 3, 4, 5, 2 ** 16, 2 ** 16 + 1];
const calls = vectors.flatMap(n => [['left', n, 5, 2], ['answer', n]]);
const oracle = source + calls.map(xs => `(write (${xs.join(' ')})) (newline)`).join('\n');
const expected = run('guile', ['--no-auto-compile', '--r7rs', '-c', oracle]).split(/\s+/).map(Number);
assert.equal(expected.length, calls.length);
function check(strategy, engine, got, mustAgree = true) {
  assert.equal(got.length, calls.length);
  const mismatches = got.flatMap((n, i) => n === expected[i] ? [] : [{ call: calls[i], scheme: expected[i], actual: n }]);
  console.log(JSON.stringify({ strategy, engine, checks: got.length, mismatches }));
  if (mustAgree) assert.deepEqual(got, expected);
}
console.log({ node: process.version, arch: process.arch, guile: run('guile', ['--version']).split('\n')[0], racket: run('racket', ['--version']) });
console.log(JSON.stringify({ calls, expected }));
const dir = mkdtempSync(join(tmpdir(), 'ctk-scheme-'));
try {
  const host = buildHost(dir);
  for (const strategy of ['blocks', 'native-tail', 'metadata-control']) {
    const program = lower(strategy);
    if (strategy === 'metadata-control') {
      // Diagnostic only. These are markers for the backend's metadata scan.
      // No binary is encoded from this shell, and no Scheme code depends on the markers.
      for (const [j, code] of program.module.codes.entries())
        code.body = program.ir.fns[j].values('tail.call').map(site => ({ op: 'return_call', x: site.attrs.func }));
    }
    if (!tk.checks() && strategy !== 'metadata-control') console.log(String(program.ir));
    const instance = instantiate(program);
    check(strategy, 'Mid', calls.map(([fn, ...xs]) => instance.invoke(fn, xs)[0]));
    const so = join(dir, strategy + '.so');
    const { asm } = compileNative(program, so, dir);
    console.log(JSON.stringify({
      strategy, functions: program.ir.fns.length, values: program.ir.size,
      blocks: program.ir.fns.reduce((n, f) => n + f.blocks.length, 0),
      tailSites: program.ir.fns.flatMap(f => f.values('tail.call')).length,
      tailBodies: asm.match(/^__ctkw_tail_body\d+:/gm)?.length ?? 0,
      asmBytes: Buffer.byteLength(asm),
    }));
    const cmds = calls.map(([fn, ...args]) => `invoke 0 ${Buffer.from(fn).toString('hex')} ${args.map(i => i.toString(16)).join(' ')}`);
    const [ok, ...out] = run(host, [], [`instantiate 0 ${so}`, ...cmds, ''].join('\n')).split('\n');
    assert.equal(ok, 'ok');
    check(strategy, 'native', out.map(line => {
      assert.match(line, /^ok [0-9a-f]+$/);
      return Number(BigInt.asIntN(32, BigInt('0x' + line.slice(3))));
    }), strategy !== 'native-tail');
    if (strategy === 'blocks') {
      const bytes = wasmBinary(program);
      const wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes));
      console.log(JSON.stringify({ strategy, wasmBytes: bytes.length }));
      check(strategy, 'Wasm', calls.map(([fn, ...xs]) => wasm.exports[fn](...xs)));
    }
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
