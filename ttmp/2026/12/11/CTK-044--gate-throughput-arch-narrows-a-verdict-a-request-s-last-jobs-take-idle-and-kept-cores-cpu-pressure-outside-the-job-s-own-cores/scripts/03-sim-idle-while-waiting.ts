// 03-sim-idle-while-waiting.ts — CTK-044's measure on the gate's simulation (tools/gate/sim): run scenarios with the
// scheduler of the working tree and report, per host, the core-minutes its cores were idle while a job of its
// architecture waited for cores, and how long each request took. Run it once on the tree before the change and once
// after (`git show 7238e1e:tools/gate/src/scheduler.ts > tools/gate/src/scheduler.ts` for the before, then restore).
//
//   node 03-sim-idle-while-waiting.ts GATE_DIR [SCENARIO…]     (default: phase-4c merge-day)
//
// A job waits from its queue time to its start (each attempt is a job of its own); it counts when the last reason it
// waited was cores or memory. Idle is the host's cores less the cores of the runs then on it.

const gate = process.argv[2];
if (!gate) throw new Error('usage: 03-sim-idle-while-waiting.ts GATE_DIR [SCENARIO…]');
const names = process.argv.slice(3).length ? process.argv.slice(3) : ['phase-4c', 'merge-day'];
const { SCENARIOS } = (await import(`${gate}/sim/scenarios/index.ts`)) as typeof import('../../../../../../tools/gate/sim/scenarios/index.ts');

for (const name of names) {
  const s = SCENARIOS.find(x => x.name === name);
  if (!s) throw new Error(`no scenario ${name}`);
  const { sim } = s.run();
  const sched = sim.sched;
  const end = Math.max(sim.now, ...sim.runs.map(r => r.end ?? sim.now));
  const out: string[] = [];
  for (const h of sched.hosts.values()) {
    const runs = sim.runs.filter(r => r.host === h.spec.name);
    const waits = [...sched.jobs.values()].filter(j => j.arch === h.spec.arch && (j.lastBlock?.kind === 'cores' || j.lastBlock?.kind === 'memory')).map(j => ({ from: j.queuedAt, to: j.startedAt ?? j.endedAt ?? end }));
    const times = [...new Set([0, end, ...runs.flatMap(r => [r.start, r.end ?? end]), ...waits.flatMap(w => [w.from, w.to])])].sort((a, b) => a - b);
    let idle = 0;
    let waiting = 0;
    let jobWait = 0;
    for (let i = 0; i + 1 < times.length; i++) {
      const t = times[i]!;
      const dt = times[i + 1]! - t;
      const n = waits.filter(w => w.from <= t && w.to > t).length;
      if (!n) continue;
      const busy = runs.filter(r => r.start <= t && (r.end ?? end) > t).reduce((x, r) => x + r.cores, 0);
      idle += Math.max(0, h.spec.cores - busy) * dt;
      waiting += dt;
      jobWait += n * dt;
    }
    out.push(`  ${h.spec.name} (${h.spec.cores} cores): ${(waiting / 60_000).toFixed(1)} min with a job waiting for cores, ${(jobWait / 60_000).toFixed(1)} job-min of waiting, ${(idle / 60_000).toFixed(1)} core-min idle meanwhile`);
  }
  const reqs = [...sched.requests.values()].filter(r => r.finishedAt !== null);
  const took = reqs.map(r => r.finishedAt! - r.submittedAt);
  console.log(`${name}: ends at ${(end / 60_000).toFixed(1)} min; ${reqs.length} requests, mean ${(took.reduce((a, b) => a + b, 0) / took.length / 60_000).toFixed(2)} min each`);
  for (const l of out) console.log(l);
  const byEvent = new Map<string, number[]>();
  for (const r of reqs) byEvent.set(r.spec.event, [...(byEvent.get(r.spec.event) ?? []), r.finishedAt! - r.submittedAt]);
  console.log(`  by event: ${[...byEvent].map(([e, xs]) => `${e} ${xs.length} × ${(xs.reduce((a, b) => a + b, 0) / xs.length / 60_000).toFixed(2)} min`).join(', ')}`);
}
