// lib/os0.js — OS-0 "Bare": a monitor that validates one program, links it to a console, runs it to completion
// and reports how it ended. Chapter 1 builds it; the sketches and checks of Part I use it.
//
//   const { os0 } = require('book:lib/os0');
//   os0(bytes, { input: 'abc', engine: 'machine' | 'native', fuel: 100000, trace: true })
//     → { status, output, counters: { steps, crossings }, error, events }
const { decode, validate, Machine } = require('book:lib/machine');

// The console device: input bytes the program can read, output bytes it has written.
function makeConsole(input = '') {
  let i = 0; const out = [];
  return {
    out,
    putc(c) { out.push(c & 255); },
    getc() { return i < input.length ? input.charCodeAt(i++) & 255 : -1; },
    text() { return String.fromCharCode(...out); },
  };
}

function os0(bytes, { input = '', engine = 'machine', fuel = 100000, trace = false } = {}) {
  const con = makeConsole(input);
  const imports = { os: { putc: (c) => con.putc(c), getc: () => con.getc() } };
  if (engine === 'native') return runNative(bytes, imports, con);
  // 1. validate: a module that fails is never run
  let mod;
  try { mod = decode(bytes); } catch (e) { return { status: 'rejected', error: e.message, output: '', counters: { steps: 0, crossings: 0 } }; }
  const v = validate(mod);
  if (!v.ok) return { status: 'rejected', error: v.error, output: '', counters: { steps: 0, crossings: 0 } };
  // 2. link: every import must be a function the monitor provides
  let m;
  try { m = new Machine(mod, imports, { fuel }); } catch (e) { return { status: 'link error', error: e.message, output: '', counters: { steps: 0, crossings: 0 } }; }
  // 3. run _start to completion: return, trap, or the fuel runs out
  m.call('_start');
  const events = [];
  while (m.running) {
    const e = m.step();
    if (trace) events.push({ ...e, stack: m.stack.slice(), locals: m.frames.length ? m.frames[m.frames.length - 1].locals.slice() : [], out: con.out.length, steps: m.counters.steps, crossings: m.counters.crossings });
  }
  return { status: m.status, output: con.text(), counters: { ...m.counters }, error: m.trapped ? m.trapped.message : null, events, machine: m };
}

// The same monitor on the host's own engine. It cannot count steps, and it cannot stop a program that never returns.
function runNative(bytes, imports, con) {
  const counters = { steps: null, crossings: 0 };
  const wrap = {}; for (const [mod, fns] of Object.entries(imports)) { wrap[mod] = {}; for (const [k, f] of Object.entries(fns)) wrap[mod][k] = (...a) => { counters.crossings++; return f(...a); }; }
  if (!WebAssembly.validate(bytes)) return { status: 'rejected', error: 'WebAssembly.validate returned false', output: '', counters };
  let inst;
  try { inst = new WebAssembly.Instance(new WebAssembly.Module(bytes), wrap); } catch (e) { return { status: 'link error', error: e.message, output: '', counters }; }
  counters.crossings++;
  try { inst.exports._start(); } catch (e) { if (e instanceof WebAssembly.RuntimeError) return { status: 'trapped', error: e.message, output: con.text(), counters }; throw e; }
  return { status: 'done', output: con.text(), counters, error: null };
}

module.exports = { os0, makeConsole };
