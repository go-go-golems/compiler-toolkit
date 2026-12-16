// lib/scenarios-17.js — the runs of Chapter 17 on OS-9 (lib/os9.js), shared by its figures, sketch and check.
// Each function builds a Courier, places processes and channels, runs it, and returns it. With { trace: true } it
// also records, after every logged event, who holds every channel end and where every channel's state is.
const { Courier } = require('book:lib/os9');
const P = require('book:lib/programs-17');

function traced(os, on) {
  if (!on) return os;
  os.trace = [];
  const note = os.note.bind(os);
  os.note = (e) => {
    const r = note(e);
    os.trace.push({ i: os.log.length - 1, t: os.clock, owners: os.owners(), loc: os.chans.map((c) => c.loc),
      handles: os.procs.map((p) => ({ pid: p.pid, name: p.name, node: p.node, status: p.status, handles: p.handles.slice() })),
      counters: { ...os.counters }, out: { alpha: os.text('alpha'), beta: os.text('beta') } });
    return r;
  };
  return os;
}
const S = {};
// producer on one node, consumer on another, over a channel made on alpha
S.pipeline = ({ ends = 'linear', from = 'alpha', to = 'beta', n = 5, latency = 500, trace } = {}) => {
  const os = traced(new Courier({ ends, latency }), trace), c = os.channel('alpha');
  os.spawn(from, P.producer(n), { ends: [c.out], name: 'producer' }); os.spawn(to, P.consumer, { ends: [c.in], name: 'consumer' });
  return os.run();
};
// a client on alpha gives the server on beta the output end of a private reply channel
S.reply = ({ ends = 'linear', latency = 500, trace } = {}) => {
  const os = traced(new Courier({ ends, latency }), trace), c = os.channel('beta');
  os.spawn('beta', P.server(1), { ends: [c.in], name: 'server' }); os.spawn('alpha', P.client('a'), { ends: [c.out], name: 'client' });
  return os.run();
};
// the wanderer starts on alpha, reading from a producer on beta, and moves to beta after k values
S.wander = ({ ends = 'linear', crash = 'none', k = 5, n = 10, latency = 500, trace } = {}) => {
  const os = traced(new Courier({ ends, latency }), trace), c = os.channel('alpha');
  os.spawn('beta', P.producer(n), { ends: [c.out], name: 'producer' }); os.spawn('alpha', P.wanderer(k), { ends: [c.in], name: 'wanderer' });
  if (crash !== 'none') os.hooks.arrive = () => os.crash(crash);
  return os.run();
};
// the agent on alpha asks the squares server on beta for k squares, from where it is or after travelling
S.agent = ({ k = 10, travel = 1, memory = 'changed', latency = 500, ends = 'linear', trace } = {}) => {
  const os = traced(new Courier({ ends, latency, memory }), trace), req = os.channel('beta'), rep = os.channel('beta');
  os.spawn('beta', P.squares, { ends: [req.in, rep.out], name: 'squares' }); os.spawn('alpha', P.agent(k, travel), { ends: [req.out, rep.in], name: 'agent' });
  return os.run();
};
// the most holders any end had at any moment of a traced run (an end in flight counts as held once)
S.maxHolders = (os) => Math.max(...os.trace.map((s) => Math.max(...s.owners.map((o) => o.holders.length + (o.flying ? 1 : 0)))));
module.exports = S;
