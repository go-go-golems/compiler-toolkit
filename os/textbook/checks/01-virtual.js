// checks/01-virtual.js — the claims of Chapter 1, asserted against the code that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat'), { decode, validate } = require('book:lib/machine'), { os0 } = require('book:lib/os0');
const P = require('book:lib/programs');
const md = fs.readFileSync(path.join(__dirname, '../chapters/01-virtual.md'), 'utf8');

require('wabt')().then((wabt) => {
  const all = { hello: P.hello, upper: P.upper, spin: P.spin, oob: P.oob, ...P.invalid };
  // lib/wat.js gives the same bytes as wabt for every program in the chapter
  for (const [k, src] of Object.entries(all)) {
    const ref = Buffer.from(wabt.parseWat(k + '.wat', src).toBinary({}).buffer);
    assert.deepStrictEqual(Buffer.from(wat(src)), ref, `${k}: lib/wat.js and wabt disagree`);
  }
  // the hello listing in §1.3 is the program the book runs
  const listings = [...md.matchAll(/```wat\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  assert.deepStrictEqual(listings, [P.hello, P.upper, P.oob].map((p) => p.replace(/\\\\n/g, '\\n')), 'a listing differs from lib/programs.js');
  // §1.6: one crossing costs far more than a compiled instruction on the browser's engine (the text says about 200)
  { const loop = (body) => `(module (import "os" "f" (func $f (param i32))) (func (export "run") (param $n i32) (local $i i32) (local $s i32)
      block $done
      loop $top
      local.get $i
      local.get $n
      i32.ge_u
      br_if $done
      ${body}
      local.get $i
      i32.const 1
      i32.add
      local.set $i
      br $top
      end
      end))`;
    const plain = new WebAssembly.Instance(new WebAssembly.Module(wat(loop('local.get $s\nlocal.get $i\ni32.add\nlocal.set $s'))), { os: { f() {} } }).exports.run;
    const calls = new WebAssembly.Instance(new WebAssembly.Module(wat(loop('local.get $i\ncall $f'))), { os: { f() {} } }).exports.run;
    const N = 5e6, time = (f) => { f(N); const t = process.hrtime.bigint(); f(N); return Number(process.hrtime.bigint() - t) / N; };
    const a = time(plain), b = time(calls);
    assert.ok((b - a) / (a / 9) > 20, `a crossing should cost far more than an instruction: ${a.toFixed(2)} ns vs ${b.toFixed(2)} ns per iteration`); }
  // "The binary form of this module is 103 bytes"; "call $putc: opcode 0x10 and function index 0"
  const { bytes, map } = wat.withMap(P.hello);
  assert.strictEqual(bytes.length, 103);
  const call = map.funcs[0].instrs.find((i) => i.op === 'call');
  assert.deepStrictEqual([...bytes.slice(call.at, call.end)], [0x10, 0x00]);
  // Figure 1.4: 17 instructions, a type stack never deeper than 2
  const v = validate(decode(bytes), { trace: true });
  assert.ok(v.ok); assert.strictEqual(v.trace.length, 17);
  assert.strictEqual(Math.max(...v.trace.map((t) => t.stack.length)), 2);
  // §1.5: our validator and the engine reject the same six modules, with the messages in the table
  const msgs = {
    underflow: 'i32.add needs more values than the stack holds: it holds 1',
    leftover: 'the function ends with 1 value too many on the stack',
    depth: 'branch depth 2 is out of range: only 2 enclosing labels',
    nomemory: 'i32.load needs a memory, and the module has none',
    ifresult: 'an if with a result needs an else',
    callargs: 'call needs more values than the stack holds: it is empty',
  };
  for (const [k, src] of Object.entries(all)) {
    const b = wat(src), ours = validate(decode(b));
    assert.strictEqual(ours.ok, WebAssembly.validate(b), `${k}: validators disagree`);
    if (msgs[k]) { assert.ok(ours.error.endsWith(msgs[k]), `${k}: message is "${ours.error}"`); assert.ok(md.includes('`' + msgs[k] + '`'), `${k}: message missing from the chapter`); }
  }
  // §1.6: steps = 12n + 8 and crossings = n + 1, for n = 0…12
  for (let n = 0; n <= 12; n++) {
    const r = os0(wat(P.hello.replace('"hello\\n"', `"${'x'.repeat(n)}"`)));
    assert.deepStrictEqual(r.counters, { steps: 12 * n + 8, crossings: n + 1 }, `n = ${n}`);
  }
  // §1.7: the table of four programs, and agreement with the browser's engine on the first three
  const table = { hello: ['', 'done', 'hello\n', 80, 7], upper: ['Hi, os-0!', 'done', 'HI, OS-0!', 149, 20], oob: ['', 'trapped', 'H', 4, 2], spin: ['', 'out of fuel', '', 1000, 1] };
  for (const [k, [input, status, output, steps, crossings]] of Object.entries(table)) {
    const r = os0(wat(P[k]), { input, fuel: 1000 });
    assert.deepStrictEqual([r.status, r.output, r.counters.steps, r.counters.crossings], [status, output, steps, crossings], k);
    if (k !== 'spin') { const n = os0(wat(P[k]), { input, engine: 'native' }); assert.deepStrictEqual([n.status, n.output, n.counters.crossings], [status, output, crossings], `${k} native`); }
  }
  // the oob trap is at address 65,536, one past the end of one page
  assert.match(os0(wat(P.oob)).error, /at 65536, memory is 65536 bytes/);
  // the Try it: step 40 of upper has written HI
  const up = os0(wat(P.upper), { input: 'Hi, os-0!', trace: true });
  assert.strictEqual(up.output.slice(0, up.events[39].out), 'HI');
  console.log('checks/01-virtual.js: ok');
});
