// Verify both executor architectures for this ticket. Keep the shared workspace policy unchanged.
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  for (const name of ['test/tools/gate', 'typecheck/tools/gate']) {
    g.suite.replace(name, s => ({ ...s, arch: ['x64', 'arm64'] }));
  }
};
