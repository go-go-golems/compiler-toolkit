// What the IR view offered before this ticket: the diff of one step of each example, as text and as a screenshot.
// From the repository root, after `npm run build -w apps/workbench -- --js`. Argument: the output prefix in sources/.
import { Browser } from '../../../../../../apps/workbench/build/cdp.ts';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';

const prefix = process.argv[2] ?? 'before';
const out = name => new URL(`../sources/${prefix}-${name}`, import.meta.url);
const cases = [['twice', 'twice', 'f64.add'], ['gcd', 'gcd', 'i32.rem'], ['stack', 'calculate', 'add']];
const browser = await Browser.launch();
const report = {};
try {
  const page = await browser.newPage();
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.goto(pathToFileURL(resolve('apps/workbench/dist/workbench-js.html')).href + '#twice');
  await page.waitFor('window.workbench?.S.project && workbench.targets.length');
  for (const [id, , op] of cases) {
    await page.eval(`workbench.openProject('${id}', { quiet: true }).then(() => 1)`);
    const fn = await page.eval('workbench.S.fn');
    await page.eval(`(() => { workbench.open('settings'); document.querySelector('[name=train]').checked = true; document.querySelector('[data-inspect]').click(); })()`);
    await page.waitFor("workbench.S.outputs.has('rv32')", 300000);
    report[id] = await page.eval(`(() => {
      const w = workbench, steps = w.steps(w.S.fn);
      return { fn: w.S.fn, steps: steps.map((s, i) => [i, s.group + '/' + s.stage, s.ir ? s.ir.ir + ' ' + s.ir.lines.length + ' lines' : s.removed ? 'removed' : '']) ,
        ir: steps.map((s, i) => s.ir ? '== ' + i + ' ' + s.group + '/' + s.stage + '\\n' + s.ir.lines.map(l => l.text + (l.loc ? '   ; ' + l.loc : '')).join('\\n') : '').filter(Boolean).join('\\n') };
    })()`);
    writeFileSync(out(`${id}-steps.txt`), report[id].ir + '\n');
    console.log(id, fn, JSON.stringify(report[id].steps.filter(s => s[2])));
    // The first Mid step after lowering that changes the function, shown as a diff
    await page.eval(`(() => {
      const w = workbench, steps = w.steps(w.S.fn);
      const lower = steps.findIndex(s => s.ir?.ir === 'mid');
      const k = steps.findIndex((s, i) => i > lower && s.ir);
      w.S.step.set(w.S.fn, k); w.open('ir'); w.S.diff = true; w.emit('step', 'diff');
    })()`);
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(out(`${id}.png`), Buffer.from(data, 'base64'));
  }
} finally {
  await browser.close();
}
