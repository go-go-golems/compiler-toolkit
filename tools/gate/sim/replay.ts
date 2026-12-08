// replay.ts — a finished scenario played back through the dashboard's API (src/dash.ts, CTK-030 phase 4): the
// simulated scheduler as the scenario left it, sliced at a time that moves `speed` times faster than the wall clock
// from the scenario's start to its end, then stays there. The page cannot tell it from the server, except by the bar's
// `replay` and the clock's speed; the history scrubber reaches every moment of the scenario.
//
//   node sim/run.ts NAME --serve [--port 8731] [--speed 60] [--start MIN] [--at-end]

import type { DashSource } from '../src/dash.ts';
import type { Sim } from './sim.ts';

export interface Replay extends DashSource {
  /** the scenario's last moment */
  end: number;
}

/** `fromMs`: where the playback starts on the scenario's clock */
export function replay(sim: Sim, o: { speed?: number; atEnd?: boolean; fromMs?: number } = {}): Replay {
  const speed = o.speed ?? 60;
  let end = sim.now;
  for (const j of sim.sched.jobs.values()) end = Math.max(end, j.endedAt ?? j.startedAt ?? j.queuedAt);
  for (const r of sim.sched.requests.values()) end = Math.max(end, r.finishedAt ?? r.submittedAt);
  const wall0 = Date.now();
  const now = (): number => (o.atEnd ? end : Math.min(end, (o.fromMs ?? 0) + (Date.now() - wall0) * speed));
  return {
    sched: sim.sched,
    now,
    rate: () => (now() < end ? speed : 0),
    startedAt: 0,
    live: false,
    end,
  };
}
