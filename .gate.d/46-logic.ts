// The logic textbook: its page builds, and every chapter's claims hold on its own engines.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

export default (g: GateConfig) => {
  g.suite({
    name: 'logic/textbook',
    what: 'Build the logic textbook and check the claims of its chapters',
    cwd: 'logic/textbook',
    argv: ['npm', 'test'],
    report: 'exit',
    arch: ['x64', 'arm64'],
    jobs: 2,
    minutes: 1.3,
    timeout: 20,
    workspaces: ['logic/textbook'],
    inputs: { own: ['**'], npm: true },
    expect: { ok: at(1) },
    tiers: ['quick', ...ALL],
  });
};
