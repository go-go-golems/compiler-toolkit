// The developer's live comparison needs Elixir and Erlang on the host.
// The normal package tests replay the captured parser output and BEAM results.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NODE } from '#gate/lib.ts';

export default (g: GateConfig) => {
  g.suite({
    name: 'live/elixir',
    what: 'Parse Demo with Elixir and compare Ex with BEAM on the trusted fixture',
    cwd: 'apps/elixir',
    argv: [...NODE, 'test/live.ts'],
    report: 'exit',
    arch: ['x64'],
    jobs: 1,
    minutes: 0.1,
    timeout: 5,
    workspaces: ['apps/elixir'],
    expect: { ok: at(1) },
    tiers: ALL,
  });
  g.join('test', { suites: ['live/elixir'], when: 'reached', strength: 'required', why: 'live Elixir differential' });
};
