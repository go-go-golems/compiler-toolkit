// Each project ships its own headless checks and builds its browser artifacts.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at } from '#gate/lib.ts';

export default (g: GateConfig) => {
  for (const ws of ['os/textbook', 'os/pulse']) {
    g.suite({
      name: 'test/' + ws,
      what: ws === 'os/textbook' ? 'Build the reader and check chapter claims' : 'Build and check Pulse, PatchOS and the workstation',
      cwd: ws,
      argv: ['npm', 'test'],
      report: 'exit',
      arch: ['x64', 'arm64'],
      jobs: 1,
      minutes: ws === 'os/textbook' ? 1.6 : 1,
      timeout: 20,
      workspaces: [ws],
      inputs: {
        own: ['**'],
        npm: true,
        // Chapters 3 and 10 quote the broker and its tests.
        paths: ws === 'os/textbook' ? ['os/pulse/os/kernel.ts', 'os/pulse/os/check.ts', 'os/pulse/os/synth.ts'] : [],
      },
      expect: { ok: at(1) },
      tiers: ['quick', ...ALL],
    });
  }
};
