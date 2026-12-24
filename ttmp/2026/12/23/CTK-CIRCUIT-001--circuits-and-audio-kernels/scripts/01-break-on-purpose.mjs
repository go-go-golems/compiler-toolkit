// Break the compiler on purpose, one place at a time, and see
// whether its tests notice.
//
//   node 01-break-on-purpose.mjs [01-places.txt] > ../sources/01-break-on-purpose.txt
//
// A place is a file of apps/circuit with a description, the text
// that is there, and the text to put instead, separated by lines of
// `--`; places are separated by lines of `====`. The file is put
// back after each run. Do not run it in a tree you are editing.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const APP = here('../../../../../../apps/circuit/');
const list = readFileSync(process.argv[2] ?? here('01-places.txt'), 'utf8')
  .split('\n====\n')
  .map((t) => {
    const [head, from, to] = t.replace(/\n$/, '').split('\n--\n');
    const [file, ...what] = head.trim().split(' ');
    return { file, what: what.join(' '), from, to: to ?? '' };
  });
let missed = 0;

for (const { file, what, from, to } of list) {
  const text = readFileSync(APP + file, 'utf8');
  if (text.split(from).length !== 2) throw new Error(`${file}: "${what}" is there ${text.split(from).length - 1} times`);
  writeFileSync(APP + file, text.replace(from, () => to));
  const r = spawnSync('sh', ['-c', 'node --conditions=ctk-source --test test/*.test.ts'], { cwd: APP, encoding: 'utf8', timeout: 300_000 });
  writeFileSync(APP + file, text);
  const failed = [...r.stdout.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => m[1]);
  // null: stopped by the timeout, which is an answer too
  const noticed = r.status !== 0;
  if (!noticed) missed++;
  const late = r.status === null ? ', stopped after five minutes' : '';
  console.log(`${noticed ? 'noticed' : 'MISSED '} ${file}: ${what}. ${failed.length} tests fail${failed.length ? `, first: ${failed[0]}` : ''}${late}`);
}

console.log(`${list.length} places, ${missed} not noticed`);
