// 07-vault-report-pr25-lineage-screenshots.ts — the workbench's Lineage view for one value, for the PR #25 vault report:
// run once on a tree before CTK-027 (0f36cec) and once on one after, to show what provenance names. Uses the
// workbench's own DevTools client (apps/workbench/build/cdp.ts) and opens dist/workbench-full.html from file://, as a
// user would. Build first: npm run build -w apps/workbench -- --full (CTK_THIRD_PARTY must point at _third_party when
// the tree is a copy outside the worktrees).
//
//   node 07-vault-report-pr25-lineage-screenshots.ts <worktree> <out png> [project] [function] [value]
//
// Defaults: the example project `loops`, function `main`, value `%105` (a call of vfprintf that inline made, simplify
// moved and dead changed). The "compiler" layout shows the IR, the passes and the Lineage view at once. The facts
// (the steps of the function's trace and the value's history) are printed as JSON on stdout.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [wt, outArg, project = 'loops', fn = 'main', ref = '%105'] = process.argv.slice(2);
if (!wt || !outArg) throw new Error('usage: 07-vault-report-pr25-lineage-screenshots.ts <worktree> <out png> [project] [function] [value]');
const out = resolve(outArg);
mkdirSync(dirname(out), { recursive: true });
const { Browser } = await import(pathToFileURL(join(resolve(wt), 'apps/workbench/build/cdp.ts')).href);
const pageUrl = pathToFileURL(join(resolve(wt), 'apps/workbench/dist/workbench-full.html')).href;

const W = 1680;
const H = 900;
const facts: Record<string, unknown> = {};
const b = await Browser.launch([`--window-size=${W},${H}`]);
try {
  const page = await b.newPage();
  await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await page.goto(pageUrl + '#' + project);
  await page.waitFor('window.workbench && workbench.S.project && workbench.targets.length', 120000);
  await page.eval(`workbench.openProject(${JSON.stringify(project)}, { quiet: true, layout: false }).then(() => (workbench.dock.applyLayout('compiler'), 1))`);
  facts.compile = await page.eval(`workbench.compile().then(s => ({ ok: s.ok, ms: Math.round(s.ms), fns: s.functions.length }))`, 600000);
  await page.eval(`(workbench.S.fn = ${JSON.stringify(fn)}, workbench.emit('fn'), workbench.open('ir'), workbench.open('passes'), workbench.open('lineage'), 1)`);
  // the IR view at the function's last mid step (dead), where the value is
  await page.eval(`(() => { const st = workbench.steps(${JSON.stringify(fn)}); let k = -1; st.forEach((s, i) => { if (s.group === 'mid') k = i; }); workbench.S.step.set(${JSON.stringify(fn)}, k); workbench.emit('fn', 'step', 'select'); return k; })()`);
  await page.eval(`workbench.select('mid', ${JSON.stringify(fn)}, ${JSON.stringify(ref)}).then(() => 1)`);
  await page.waitFor('workbench.S.lineage || workbench.S.lineageError', 60000);
  facts.steps = await page.eval(`workbench.steps(${JSON.stringify(fn)}).map(s => s.group + '/' + s.stage + (s.changed ? '*' : ''))`);
  facts.lineage = await page.eval(`(() => { const L = workbench.S.lineage; return L ? { text: L.text, history: L.history, rows: L.rows } : { error: workbench.S.lineageError }; })()`);
  await new Promise(r => setTimeout(r, 800));
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(out, Buffer.from(data, 'base64'));
  console.error(`wrote ${out}`);
  facts.console = page.console.filter((c: { type: string }) => c.type === 'exception' || c.type === 'error');
} finally {
  await b.close();
}
console.log(JSON.stringify(facts, null, 1));
process.exit(0);
