// Use the existing workspace gate cache location. Only GPL-free metadata is
// stored in the repository. Both the fetch and the actual test verify each pin.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { thirdParty } from '../../../../../../apps/wasm/src/spec/data.ts';

const data = JSON.parse(readFileSync(new URL('./jtreg.json', import.meta.url), 'utf8'));
const cache = join(thirdParty(), 'ctk-jtreg-' + data.revision);
mkdirSync(cache, { recursive: true });
const download = promisify(execFile);
await Promise.all(data.files.map(async ({ name, sha256 }) => {
  const file = join(cache, name + '.java');
  const url = 'https://raw.githubusercontent.com/openjdk/jdk/' + data.revision + '/' + data.suite + '/' + name + '.java';
  const cached = existsSync(file);
  const bytes = cached ? readFileSync(file) : (await download('curl',
    ['-fsSL', '--proto', '=https', '--proto-redir', '=https', '--retry', '2', url], { encoding: 'buffer' })).stdout;
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== sha256) throw new Error('unexpected digest for ' + name + ': ' + actual + ', check the pin and remove ' + file + ' before fetching again');
  if (!cached) {
    const temp = file + '.part-' + process.pid;
    writeFileSync(temp, bytes);
    renameSync(temp, file);
  }
  console.log('verified', name, sha256);
}));
