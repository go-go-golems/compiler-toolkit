// Walkthrough 8.1 — one synchronous call through OS-4: hello4 sends write("hello\n") to the console server and
// waits for done(6). Every byte drawn is read from the two instances' memories during a real run, and the
// counters and contract states come from the kernel's event log.
const S = require('../_svg.js');
const P = require('book:lib/programs-08');
const hx = (v) => v.toString(16).padStart(2, '0');
module.exports = () => {
  const snaps = [];
  const k = P.boot('hello', { trace: true, probe: (p, kk) => {
    const c = kk.procs.find((q) => q.name === 'client'), s = kk.procs.find((q) => q.name === 'console');
    snaps.push({ events: kk.log.length, steps: kk.steps(), c0: Array.from(c.m.memory.slice(0, 10)), c64: Array.from(c.m.memory.slice(64, 72)),
      s0: Array.from(s.m.memory.slice(0, 10)), s1024: Array.from(s.m.memory.slice(1024, 1032)), out: kk.con.text(), bytes: kk.counters.bytes, crossings: kk.crossings() });
  } });
  const r = k.run(), L = r.log;
  const del = L.find((e) => e.kind === 'deliver'), rep = L.find((e) => e.kind === 'reply');
  const at = (pred) => snaps.find(pred);
  const afterCall = at((s) => s.s0[0] === 1);
  const before = snaps[snaps.indexOf(afterCall) - 1];                 // the step just before the call
  const afterReply = at((s) => s.c64[0] === 2);
  const last = snaps[snaps.length - 1];
  const cells = (x, y, bytes, hot, label) => {
    let b = S.text(x, y - 6, label, 'mut', 'start', 'font-size="10"');
    bytes.forEach((v, i) => { b += S.rect(x + i * 19, y, 19, 18, hot ? 'f-sel acc' : 'f-fill', hot ? 'stroke-width="0.8"' : 'stroke="currentColor" stroke-width="0.4"') + S.text(x + i * 19 + 9.5, y + 13, hx(v), hot ? 'acc' : '', 'middle', S.mono + ' font-size="10"'); });
    return b;
  };
  const frame = ({ s, hot = {}, kernel, cstate, sstate, contract, note }) => {
    let b = '';
    b += S.text(16, 18, 'client: hello4', 'b') + S.text(16, 32, cstate, cstate.includes('blocked') ? 'mut' : '');
    b += cells(16, 60, s.c0, hot.c0, 'memory 0–9: the message') + cells(16, 112, s.c64, hot.c64, 'memory 64–71: reply buffer');
    b += S.line(226, 8, 226, 196, 'mut dash', 1) + S.line(454, 8, 454, 196, 'mut dash', 1);
    b += S.text(240, 18, 'kernel', 'b');
    kernel.forEach((t, i) => b += S.text(240, 40 + i * 15, t, i === 0 && hot.kernel ? 'acc' : '', 'start', 'font-size="10.5"'));
    // the console contract as two states
    const cy = 140;
    ['idle', 'busy'].forEach((n, i) => { const x = 262 + i * 110, on = contract === n; b += S.rect(x, cy, 64, 22, on ? 'f-sel acc' : 'f-paper', on ? 'stroke-width="1"' : '') + S.text(x + 32, cy + 15, n, on ? 'acc' : '', 'middle'); });
    b += S.arrow(326, cy + 6, 372, cy + 6, 'ink', 1) + S.text(349, cy - 3, 'write', 'mut', 'middle', 'font-size="10"');
    b += S.arrow(372, cy + 17, 326, cy + 17, 'ink', 1) + S.text(349, cy + 32, 'done', 'mut', 'middle', 'font-size="10"');
    b += S.text(240, cy - 14, 'contract of "console"', 'mut', 'start', 'font-size="10"');
    b += S.text(468, 18, 'console server', 'b') + S.text(468, 32, sstate, sstate.includes('blocked') ? 'mut' : '');
    b += cells(468, 60, s.s0, hot.s0, 'memory 0–9: receive buffer') + cells(468, 112, s.s1024, hot.s1024, 'memory 1024–1031: reply');
    b += S.text(468, 160, 'device', 'mut', 'start', 'font-size="10"') + S.rect(468, 166, 196, 22, 'f-fill') + S.text(474, 181, JSON.stringify(s.out), '', 'start', S.mono);
    b += S.line(16, 204, 664, 204, 'hair', 1);
    b += S.text(16, 222, `steps ${s.steps}`, '', 'start', S.mono) + S.text(130, 222, `crossings ${s.crossings}`, '', 'start', S.mono) + S.text(270, 222, `bytes copied ${s.bytes}`, hot.bytes ? 'acc' : '', 'start', S.mono);
    if (note) b += S.text(664, 222, note, 'mut', 'end');
    return S.svg(680, 232, b);
  };
  const callSteps = afterCall.steps;
  return {
    title: 'One synchronous call through the OS-4 kernel',
    frames: [
      { svg: frame({ s: before, cstate: 'running: next is call $call', sstate: 'blocked in recv(0, 0, 512)', kernel: ['console server waits on endpoint 0', 'no message is buffered'], contract: 'idle' }),
        caption: `The console server ran first and blocked in \`recv\`: it waits on the endpoint for a message of at most 512 bytes at its address 0. The client has built its message at its own address 0: tag 1, which the contract names \`write\`, then the six bytes of \`hello\\n\`. Its next instruction is \`call $call\` with handle 0, the message (0, 10) and a reply buffer (64, 64). Nothing has been copied yet.` },
      { svg: frame({ s: { ...before, bytes: 10, crossings: before.crossings + 1, steps: before.steps + 1 }, hot: { kernel: true, bytes: true }, cstate: 'in the kernel: ipc.call', sstate: 'blocked in recv', kernel: [`lift: copy ${del.len} bytes out of the client`, `tag 1 is ${del.tag}, a message "in" to the server`, `contract: ${del.state[0]} → ${del.state[1]} is allowed`, 'the client will wait for the reply'], contract: del.state[1] }),
        caption: `The call is a crossing into the kernel, the fourth of the run. The kernel first *lifts* the message: it copies the ${del.len} bytes out of the client's memory into its own (${del.len} bytes copied) and checks that copy, not the client's buffer. Tag 1 is \`write\`, it travels from client to server, its one field is \`bytes\`, and the channel is in state \`idle\`, where \`write\` is allowed. The channel moves to \`busy\`.` },
      { svg: frame({ s: afterCall, hot: { s0: true, bytes: true }, cstate: 'blocked: waiting for the reply', sstate: 'ready: recv will return 10', kernel: [`lower: copy ${del.len} bytes into the server`, 'the server becomes ready', 'the client blocks', 'context switch to the server'], contract: 'busy' }),
        caption: `The server is waiting, so the kernel *lowers* the message at once: it copies the ${del.len} bytes into the server's receive buffer (${afterCall.bytes} bytes copied so far) and makes the server ready, with 10 as the result of its \`recv\`. The client's call does not return; the client is blocked until the reply comes. The kernel switches to the server. That was step ${callSteps} of the whole system.` },
      { svg: frame({ s: afterReply, hot: { c64: true, s1024: true, bytes: true }, cstate: 'ready: call will return 8', sstate: 'blocked in recv again', kernel: [`reply: lift ${rep.len} bytes, ${rep.state[0]} → ${rep.state[1]}`, `lower ${rep.len} bytes into the client`, 'then receive again: reply_recv', 'is one crossing, not two'], contract: rep.state[1] }),
        caption: `The server put six bytes on the device with six crossings of \`dev.putc\`, wrote \`done(6)\` at its address 1024 and called \`reply_recv\`. In one crossing the kernel lifted the reply (8 bytes), checked it against the contract (\`done\` is allowed in \`busy\`, and the channel returns to \`idle\`), lowered it into the client's reply buffer, and blocked the server in \`recv\` again: ${afterReply.bytes} bytes copied.` },
      { svg: frame({ s: last, cstate: 'done: _start returned', sstate: 'blocked in recv: idle', kernel: ['nothing is ready: the run ends', 'the server stays, waiting'], contract: 'idle', note: `${r.counters.switches} context switches` }),
        caption: `The client's call returns 8, the length of the reply, and the client ends. Nothing is ready and the server is waiting for a request, so the run is over. One request cost two messages, ${r.counters.bytes} bytes copied (each message twice: lifted, then lowered), ${r.counters.ipc} IPC crossings (\`recv\`, \`call\`, \`reply_recv\`) and ${r.counters.switches} context switches.` },
    ],
  };
};
