// The comparison across an edit (JS) and in the C workbench. Build both pages first.
import { Browser } from '../../../../../../apps/workbench/build/cdp.ts';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';

const browser = await Browser.launch();
try {
  const page = await browser.newPage();
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const shot = async name => writeFileSync(new URL(`../sources/after-${name}.png`, import.meta.url), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  const url = f => pathToFileURL(resolve('apps/workbench/dist/' + f)).href;
  const ready = () => page.waitFor('window.workbench?.S.project && workbench.targets.length', 60000);
  await page.goto(url('workbench-js.html') + '#gcd');
  await ready();
  const inspect = async () => {
    await page.eval("(() => { workbench.open('settings'); document.querySelector('[name=train]').checked = true; document.querySelector('[data-inspect]').click(); })()");
    await page.waitFor("workbench.S.outputs.has('rv32') && !workbench.S.busy && !workbench.S.rev.stale", 300000);
  };
  await inspect();
  await page.eval(`(() => { const w = workbench; w.goTo('gcd', w.steps('gcd').findIndex(s => s.ir && s.stage === 'simplify')); document.querySelector('[data-pin]').click(); })()`);
  const source = await page.eval("workbench.S.project.read('main.js')");
  console.log(source);
  await page.eval(`(async () => { const p = workbench.S.project; await p.write('main.js', p.read('main.js').replace('!== 0', '> 0').replace('!= 0', '> 0')); workbench.S.rev.edit(); })()`);
  await inspect();
  await page.eval("document.querySelector('[data-mode=diff]').click()");
  console.log(await page.eval("document.querySelector('.ir-note').innerText.replace(/\\n/g, ' ')"));
  await shot('pin-edit');

  await page.goto(url('workbench.html') + '#loops');
  await ready();
  await page.eval("workbench.openProject('loops', { quiet: true }).then(() => workbench.compile()).then(() => 1)", 120000);
  await page.eval("workbench.setTarget('x64')");
  await page.eval("workbench.output('x64').then(() => 1)", 120000);
  console.log(await page.eval(`(() => { const w = workbench; w.open('ir'); const fns = Object.keys(w.S.summary.trace.functions); const c = w.changes(w.S.fn); return JSON.stringify({ fns, fn: w.S.fn, steps: c.map(x => x.step + ' ' + w.steps(w.S.fn)[x.step].stage + ' ' + x.snap.lines.length) }); })()`));
  await page.eval(`(() => {
    const w = workbench, fn = w.S.fn, c = w.changes(fn);
    const at = c.findIndex(x => / i32\\.mul|i64\\.mul|i32\\.add/.test(x.snap.lines.map(l => l.text).join('\\n')));
    w.S.diff = true;
    w.goTo(fn, c[Math.min(at + 2, c.length - 1)].step);
    w.follow(fn, c[at].snap, c[at].snap.lines.findIndex(l => /i32\\.mul|i64\\.mul|i32\\.add/.test(l.text)));
    w.emit('diff');
  })()`);
  await new Promise(r => setTimeout(r, 300));
  await shot('c-loops');
} finally {
  await browser.close();
}
