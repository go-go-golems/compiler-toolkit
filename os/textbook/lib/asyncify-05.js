// lib/asyncify-05.js — Chapter 5's Asyncify driver: run a program that Binaryen's Asyncify pass has instrumented
// (lib/asyncified-05.js), suspending it in os.getc whenever no input has arrived, on the teaching machine or on the
// host's engine; and the same program suspended the teaching machine's way, with Machine.SUSPEND, for comparison.
//
//   const { asyncified, runAsyncify, runSuspend } = require('book:lib/asyncify-05');
//   runAsyncify(asyncified('deep2'), { chunks: ['h', 'i'], engine: 'machine' | 'native' })
//     → { output, steps, crossings, suspensions, saved: [bytes Asyncify wrote per suspension], controlCalls }
//   runSuspend(src, { chunks }) → { output, steps, crossings, suspensions }
//   chunks: input that arrives one piece at a time, each only after the program has waited for it; initial: input
//   there from the start.
//
// The protocol is Asyncify's (Zakai, 2019). Data lives at DATA: two i32s, the next free address of the save area and
// its end, then the save area. An import that wants to wait calls asyncify_start_unwind(DATA) and returns; every
// instrumented function then saves its locals and where it was into the save area and returns, up to _start. The
// host calls asyncify_stop_unwind. To continue, it calls asyncify_start_rewind(DATA) and _start again: each function
// restores its locals and skips forward to the call it was in, until the import is called a second time; the import
// calls asyncify_stop_rewind and returns the value it waited for.
const { decode, Machine } = require('book:lib/machine');
const A = require('book:lib/asyncified-05');
const DATA = 16, START = DATA + 8, END = 1024;

const b64 = (s) => (typeof Buffer !== 'undefined' ? new Uint8Array(Buffer.from(s, 'base64')) : Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));   // node or the page
const asyncified = (name, kind = 'asy1') => b64(A.modules[name][kind]);

// The teaching machine cannot call an export from inside an import, so for the two control calls an import makes
// (start_unwind, stop_rewind) the driver does what they do, sets the two globals, and adds the steps they take, which
// it measures once on a scratch machine. The two calls the host makes between runs it really makes.
function globalsOf(mod) {
  const f = mod.funcs[mod.exports.find((e) => e.name === 'asyncify_start_unwind').index - mod.imports.length];
  const sets = f.code.filter((i) => i.op === 'global.set').map((i) => i.imm);
  return { state: sets[0], data: sets[1] };
}
function controlSteps(mod, name) {
  const m = new Machine(mod, { os: { getc: () => 0, putc() {}, yield() {}, sleep() {} } });
  new DataView(m.memory.buffer).setInt32(DATA, START, true); new DataView(m.memory.buffer).setInt32(DATA + 4, END, true);
  m.call(name, name.startsWith('asyncify_start') ? [DATA] : []).run();
  return m.counters.steps;
}

function runAsyncify(bytes, { chunks = [], initial = '', engine = 'machine' } = {}) {
  const queue = chunks.map((c) => [...c].map((x) => x.charCodeAt(0))), buf = [...initial].map((x) => x.charCodeAt(0)), out = [];
  let pending, suspensions = 0, controlCalls = 0, extraSteps = 0;
  const saved = [];
  let ex, mem, m, G, stepsUnwind = 0, stepsStopRewind = 0;
  const i32 = () => new DataView(mem().buffer, mem().byteOffset);
  const control = {
    state: () => (engine === 'native' ? ex.asyncify_get_state() : m.globals[G.state]),
    startUnwind: () => { controlCalls++; if (engine === 'native') ex.asyncify_start_unwind(DATA); else { m.globals[G.state] = 1; m.globals[G.data] = DATA; extraSteps += stepsUnwind; } },
    stopRewind: () => { controlCalls++; if (engine === 'native') ex.asyncify_stop_rewind(); else { m.globals[G.state] = 0; extraSteps += stepsStopRewind; } },
    stopUnwind: () => { controlCalls++; if (engine === 'native') ex.asyncify_stop_unwind(); else m.call('asyncify_stop_unwind').run(); },
    startRewind: () => { controlCalls++; if (engine === 'native') ex.asyncify_start_rewind(DATA); else m.call('asyncify_start_rewind', [DATA]).run(); },
  };
  let crossings = 0;
  const imports = { os: {
    putc: (c) => { crossings++; out.push(c & 255); },
    getc: () => {
      crossings++;
      if (control.state() === 2) { control.stopRewind(); return pending; }           // the second call, while rewinding
      if (buf.length) return buf.shift();
      if (!queue.length) return -1;
      i32().setInt32(DATA, START, true); i32().setInt32(DATA + 4, END, true);
      control.startUnwind(); return 0;                                                // wait: unwind to the host
    },
  } };
  const start = () => { crossings++; if (engine === 'native') ex._start(); else m.call('_start').run(); };
  if (engine === 'native') { const inst = new WebAssembly.Instance(new WebAssembly.Module(bytes), imports); ex = inst.exports; mem = () => new Uint8Array(ex.memory.buffer); }
  else { const mod = decode(bytes); m = new Machine(mod, imports, { fuel: 1e7 }); mem = () => m.memory; G = globalsOf(mod); stepsUnwind = controlSteps(mod, 'asyncify_start_unwind'); stepsStopRewind = controlSteps(mod, 'asyncify_stop_rewind'); }
  start();
  while (control.state() === 1) {                                                     // unwound: the program waits
    control.stopUnwind(); suspensions++;
    saved.push(i32().getInt32(DATA, true) - START);                                  // bytes of saved locals and positions
    buf.push(...queue.shift()); pending = buf.shift();
    control.startRewind(); start();
  }
  // crossings: the host's calls of _start and of the control exports, the guest's calls of the imports
  return { output: String.fromCharCode(...out), steps: engine === 'native' ? null : m.counters.steps + extraSteps, crossings: crossings + controlCalls, suspensions, saved, controlCalls,
    status: engine === 'native' ? 'done' : m.status };
}

// the same program on the teaching machine, suspended at os.getc with Machine.SUSPEND and resumed with the byte
function runSuspend(src, { chunks = [], initial = '' } = {}) {
  const { wat } = require('book:lib/wat');
  const queue = chunks.map((c) => [...c].map((x) => x.charCodeAt(0))), buf = [...initial].map((x) => x.charCodeAt(0)), out = [];
  let suspensions = 0;
  const m = new Machine(decode(wat(src)), { os: { putc: (c) => { out.push(c & 255); }, getc: () => (buf.length ? buf.shift() : queue.length ? Machine.SUSPEND : -1) } }, { fuel: 1e7 });
  m.call('_start').run();
  while (m.status === 'suspended') { suspensions++; buf.push(...queue.shift()); m.resume(buf.shift()); m.run(); }
  return { output: String.fromCharCode(...out), steps: m.counters.steps, crossings: m.counters.crossings, suspensions, status: m.status };
}

module.exports = { asyncified, runAsyncify, runSuspend, DATA, START, END, A };
