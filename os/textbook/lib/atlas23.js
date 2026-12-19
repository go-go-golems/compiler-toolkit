// lib/atlas23.js — Chapter 23's atlas: the thirteen example operating systems side by side, each running the same
// workload (write "hello\n" to the console) through its own module and its own interface, measured in the book's
// three units. Each entry adapts one OS's API; an OS whose module is missing or whose API has changed is reported as
// not measured, with the error, instead of stopping the others.
//
//   const { ATLAS, measure, measureAll } = require('book:lib/atlas23');
//   measure('OS-4') → { os, name, ok, output, steps, crossings, bytes, moved, extra: { … }, note }
//
// `bytes` is bytes copied by Chapter 3's rule: what system calls and messages copy between a guest's linear memory
// and the kernel while the program runs, not the loader's copy of data segments. OS-12 counts its per-request copy of
// data segments as bytes copied (Chapter 21); here it is reported apart, as extra['bytes instantiated']. `moved` is
// what an exercised mechanism moves (a migration's image, a checkpoint's records); it is not bytes copied.
const { wat } = require('book:lib/wat');
const P = require('book:lib/programs'), Q = require('book:lib/programs-23');

// What each system adds, as the Preface's table states it.
const ATLAS = [
  { os: 'OS-0', name: 'Bare', chapter: 1, file: 'os0', adds: 'runs one program to completion and gives it a console' },
  { os: 'OS-1', name: 'Loader', chapter: 3, file: 'os1', adds: 'loads several programs behind a table of system calls' },
  { os: 'OS-2', name: 'Fibers', chapter: 5, file: 'os2', adds: 'switches between programs that wait, using continuations' },
  { os: 'OS-3', name: 'Fuel', chapter: 6, file: 'os3', adds: 'takes the processor back; loadable scheduling policies' },
  { os: 'OS-4', name: 'Postbox', chapter: 8, file: 'os4', adds: 'a microkernel: servers that exchange typed messages' },
  { os: 'OS-5', name: 'Keys', chapter: 10, file: 'os5', adds: 'authority as handles that can be attenuated and revoked' },
  { os: 'OS-6', name: 'Sieve', chapter: 12, file: 'os6', adds: 'accepts extension code only after a verifier proves it safe' },
  { os: 'OS-7', name: 'Monolingual', chapter: 13, file: 'os7', adds: 'one shared memory, with isolation enforced by types' },
  { os: 'OS-8', name: 'Patchwork', chapter: 14, file: 'os8', adds: 'replaces running components without stopping their clients' },
  { os: 'OS-9', name: 'Courier', chapter: 17, file: 'os9', adds: 'moves running processes and their channels between machines' },
  { os: 'OS-10', name: 'Bazaar', chapter: 19, file: 'os10', adds: 'authority that crosses the network' },
  { os: 'OS-11', name: 'Amber', chapter: 20, file: 'os11', adds: 'survives a restart with every process intact' },
  { os: 'OS-12', name: 'Tenant', chapter: 21, file: 'os12', adds: 'thousands of short-lived programs from many owners' },
];

const text = (bytes) => String.fromCharCode(...bytes);
// One adapter per OS: run the workload with that OS's module and return what it measured.
const RUN = {
  'OS-0': () => { const { os0 } = require('book:lib/os0'); const r = os0(wat(P.hello)); return { output: r.output, steps: r.counters.steps, crossings: r.counters.crossings, bytes: 0, note: 'Chapter 1’s hello, unchanged' }; },
  'OS-1': () => {
    const { OS1 } = require('book:lib/os1'); const r = new OS1().spawn(wat(Q.hello1), { personality: 'posix' });
    return { output: r.output, steps: r.counters.steps, crossings: r.counters.crossings, bytes: r.counters.copied, note: 'one write(1, buf, 6)' };
  },
  'OS-2': () => {
    const { os2 } = require('book:lib/os2'); const r = os2([{ name: 'hello', src: P.hello }], { policy: 'fibers' });
    return { output: r.output, steps: r.counters.steps, crossings: r.counters.crossings, bytes: 0, extra: { switches: r.counters.switches }, note: 'Chapter 1’s hello, unchanged' };
  },
  'OS-3': () => {
    const { OS3 } = require('book:lib/os3'); const k = new OS3({ policy: 'rr', quantum: 50 }); k.spawn('hello', wat(P.hello)); const r = k.run(100000);
    const m = k.procs[0].m;
    return { output: r.procs[0].output, steps: m.counters.steps, crossings: m.counters.crossings, bytes: 0, extra: { slices: r.slices.filter((s) => s.pid).length }, note: 'Chapter 1’s hello, preempted every 50 steps' };
  },
  'OS-4': () => {
    const { Postbox } = require('book:lib/os4'); const P8 = require('book:lib/programs-08');
    const k = new Postbox(); k.endpoint('console', P8.CONSOLE);
    k.spawn('console', P8.consoleServer, { handles: [['console', 'serve']], devices: ['console'] });
    k.spawn('hello', P8.hello4, { handles: ['console'] });
    const r = k.run();
    return { output: r.output, steps: r.counters.steps, crossings: r.counters.crossings, bytes: r.counters.bytes, extra: { messages: r.counters.messages, switches: r.counters.switches }, note: 'hello4 calls the console server (Chapter 8)' };
  },
  'OS-5': () => {
    const { Keys, R } = require('book:lib/os5'); const k = new Keys(); const con = k.file('/dev/console', '');
    k.spawn('hello', Q.hello5, { keys: [k.key(con, R.WRITE)] }); const r = k.run();
    return { output: k.text('/dev/console'), steps: r.counters.steps, crossings: r.counters.crossings, bytes: r.counters.bytes, extra: { 'rights checks': k.stats.checks }, note: 'one write through a key with the WRITE right' };
  },
  'OS-6': () => {
    const { Sieve, verify } = require('book:lib/os6'); const k = new Sieve();
    const ext = k.load(Q.hello6, { name: 'hello' }), rep = verify(wat(Q.hello6));
    const res = ext.match({ from: 1, to: 2, op: 0, len: 0, payload: new Uint8Array(0) });
    return { output: text(ext.out), steps: ext.m.counters.steps, crossings: ext.m.counters.crossings, bytes: 6, extra: { 'verifier work': rep.work }, note: 'an extension, verified before it runs; emit copies 6 bytes' };
  },
  'OS-7': () => {
    const { Monolingual } = require('book:lib/os7'); const k = new Monolingual(Q.hello7, { arrangement: 'one' }); const r = k.run(['hello']);
    if (r.failures && r.failures.length) throw new Error(JSON.stringify(r.failures));
    return { output: r.output, steps: r.counters.steps, crossings: r.counters.crossings, bytes: 0, note: 'putc statements in OS-7’s language, compiled into one shared module' };
  },
  'OS-8': () => {
    const { Patchwork } = require('book:lib/os8'); const k = new Patchwork({ interfaces: Q.CONSOLE8 });
    const svc = k.service('console', wat(Q.console8), { version: 1 }); const c = k.spawn('hello', wat(Q.hello8)); k.run();
    const n = svc.machine.globals[0], out = text(svc.machine.memory.slice(16, 16 + n));
    return { output: out, steps: c.machine.counters.steps + svc.machine.counters.steps, crossings: c.machine.counters.crossings + svc.machine.counters.crossings, bytes: 0, extra: { calls: k.calls.length }, note: 'putc is a call to the console service (console@1)' };
  },
  'OS-9': () => {
    const { Courier } = require('book:lib/os9'); const os = new Courier({ latency: 500 }); const p = os.spawn('alpha', P.hello); os.run();
    const m = p.machine;
    return { output: text(p.out), steps: m.counters.steps, crossings: m.counters.crossings, bytes: 0, note: 'Chapter 1’s hello on one node' };
  },
  'OS-10': () => {
    const { Net } = require('book:lib/os10'); const net = new Net(); const k = net.kernel('K1'); const c = k.spawn('hello', wat(P.hello)); net.run();
    return { output: text(c.out), steps: c.machine.counters.steps, crossings: c.machine.counters.crossings, bytes: 0, note: 'Chapter 1’s hello, no handles' };
  },
  'OS-11': () => {
    const { World } = require('book:lib/os11'); const w = new World({ output: 'direct' }); const a = w.node('A'); const p = a.spawn('hello', wat(P.hello)); w.run();
    return { output: w.screen.join(''), steps: p.machine.counters.steps, crossings: p.machine.counters.crossings, bytes: 0, note: 'Chapter 1’s hello, no checkpoint taken' };
  },
  'OS-12': () => {
    const { OS12 } = require('book:lib/os12'); const os = new OS12({ start: 'cold', keepAlive: 0 }); const t = os.deploy('t', { src: Q.hello12 }); os.submit({ at: 0, tenant: 't', input: '' });
    const r = os.run().requests[0];
    const inst = t.snap.datas.reduce((n, d) => n + d.bytes.length, 0);   // the data segment the cold start copied in
    return { output: r.output, steps: r.steps, crossings: r.crossings, bytes: r.bytes - inst, extra: { 'bytes instantiated': inst }, note: 'hello as a function: a cold start copies its data segment in' };
  },
};

// The same workload with the system's own mechanism exercised: what the mechanism costs when it is used.
const EXERCISE = {
  'OS-9': () => {
    const { Courier } = require('book:lib/os9'); const os = new Courier({ latency: 500 }); const p = os.spawn('alpha', Q.hello9); os.run();
    return { output: text(p.out), steps: p.machine.counters.steps, crossings: p.machine.counters.crossings, bytes: 0, moved: os.counters.moveBytes, extra: { moves: os.counters.moves, node: p.node }, note: 'moves to beta after "hel": the image it sends is the bytes moved' };
  },
  'OS-11': () => {
    const { World } = require('book:lib/os11'); const w = new World({ output: 'direct' }); const a = w.node('A'); const p = a.spawn('hello', wat(P.hello)); w.every(10, 'A'); w.run();
    return { output: w.screen.join(''), steps: p.machine.counters.steps, crossings: p.machine.counters.crossings, bytes: 0, moved: a.store.bytes, extra: { commits: a.store.commits().length, blocks: a.store.copied / 1024 }, note: 'one checkpoint: the bytes moved are what the store holds' };
  },
};
function exercise(os) {
  const a = ATLAS.find((x) => x.os === os);
  try { const r = EXERCISE[os](); return { ...a, ok: r.output === 'hello\n', ...r, extra: r.extra || {} }; }
  catch (e) { return { ...a, ok: false, error: e.message, extra: {} }; }
}

function measure(os) {
  const a = ATLAS.find((x) => x.os === os);
  try { const r = RUN[os](); return { ...a, ok: r.output === 'hello\n', ...r, extra: r.extra || {} }; }
  catch (e) { return { ...a, ok: false, error: e.message, extra: {} }; }
}
const measureAll = () => ATLAS.map((a) => measure(a.os));

module.exports = { ATLAS, measure, measureAll, exercise, RUN, EXERCISE };
