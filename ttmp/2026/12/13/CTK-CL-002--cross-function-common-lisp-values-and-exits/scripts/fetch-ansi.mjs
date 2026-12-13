// Cache only the five upstream files. Never load an unverified download into SBCL.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { thirdParty } from '../../../../../../apps/wasm/src/spec/data.ts';

const pin = JSON.parse(readFileSync(new URL('./ansi.json', import.meta.url), 'utf8'));
const cache = join(thirdParty(), 'ctk-cl-ansi-' + pin.revision);
mkdirSync(cache, { recursive: true });
const download = promisify(execFile);
await Promise.all(Object.entries(pin.files).map(async ([name, sha256]) => {
  const file = join(cache, name);
  const url = ['https://raw.githubusercontent.com', pin.repository, pin.revision, pin.directory, name].join('/');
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
