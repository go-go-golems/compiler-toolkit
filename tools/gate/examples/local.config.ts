// local.config.ts — a configuration for `node src/server.ts`: this machine as the only host, and a stand-in runner.
// In the repository, `command` would return a suite's argv from the repository's configuration (.gate.d/) with the job's items.

import { fileURLToPath } from 'node:url';
import type { LocalOptions } from '../src/local.ts';

const worker = fileURLToPath(new URL('../test/fixtures/worker.mjs', import.meta.url));

export default {
  host: { name: 'here', arch: process.arch === 'arm64' ? 'arm64' : 'x64', cores: 4 },
  command: () => ({ argv: [process.execPath, worker, '100'] }),
} satisfies LocalOptions;
