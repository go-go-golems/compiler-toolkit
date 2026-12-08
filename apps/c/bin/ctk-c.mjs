#!/usr/bin/env node
// ctk-c: runs the compiler's TypeScript sources with node (type stripping), against the toolkit's sources.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.ts');
const r = spawnSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', cli, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
