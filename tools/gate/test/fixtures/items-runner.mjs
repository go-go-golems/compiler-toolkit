// items-runner.mjs — a stand-in for a suite's runner under the job contract (ctk-records/2), for remote.test.ts:
//   node items-runner.mjs list N            prints N items, i1 … iN, one per line (its lister)
//   node items-runner.mjs run PER_MS        runs the items GATED_ITEMS names (all N=20 when unset), one line each in
//                                           GATED_RESULTS; an item whose name starts with `bad` fails, one that starts
//                                           with `die` ends the runner (exit 3) before its line
//   node items-runner.mjs whole             writes three lines (keys a, a, b) for a suite run whole
//   node items-runner.mjs peek PER_MS       as run, after looking for secret.txt in its directory (an input it may not
//                                           declare: an enforced run then fails it)
//   node items-runner.mjs crash             dies before its first line, as a runner whose import throws (CTK-035)
//   node items-runner.mjs spin PER_MS       as run, each item a busy loop of PER_MS (CPU the executor samples, CTK-037)
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const [mode, arg] = process.argv.slice(2);
if (mode === 'list') {
  for (let i = 1; i <= Number(arg); i++) process.stdout.write(`i${i}\n`);
} else if (mode === 'run' || mode === 'peek' || mode === 'spin') {
  if (mode === 'peek') process.stdout.write(`secret.txt is ${existsSync('secret.txt') ? 'here' : 'not here'}\n`);
  const file = process.env.GATED_ITEMS;
  const items = file && existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : Array.from({ length: 20 }, (_, i) => `i${i + 1}`);
  for (const item of items) {
    if (mode === 'spin') for (const t = Date.now(); Date.now() - t < Number(arg); );
    else await new Promise(r => setTimeout(r, Number(arg)));
    // an item named die… ends the runner before its line, as a runner that crashes mid-batch (CTK-041)
    if (item.startsWith('die')) process.exit(3);
    appendFileSync(process.env.GATED_RESULTS, `${JSON.stringify({ schema: 'ctk-records/2', item, key: 'k', outcome: item.startsWith('bad') ? 'fail' : 'pass', ms: Number(arg) })}\n`);
  }
} else if (mode === 'crash') {
  process.stdout.write('loading the kernels\n');
  const m = undefined;
  m.tags.length; // TypeError: Cannot read properties of undefined (reading 'tags')
} else if (mode === 'whole') {
  const line = (item, key) => `${JSON.stringify({ schema: 'ctk-records/2', item, key, outcome: 'pass', ms: 1 })}\n`;
  appendFileSync(process.env.GATED_RESULTS, line('f1', 'a') + line('f2', 'a') + line('f3', 'b'));
}
