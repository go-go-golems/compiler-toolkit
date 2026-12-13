// From the repository root, after building the JS workbench. Use the ticket's task/listing suite.
import { Browser } from '../../../../../../apps/workbench/build/cdp.ts';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';

const browser = await Browser.launch();
try {
  const page = await browser.newPage();
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.goto(pathToFileURL(resolve('apps/workbench/dist/workbench-js.html')).href + '#twice');
  await page.waitFor('window.workbench?.S.project && workbench.targets.length');
  await page.waitFor("document.querySelector('[data-guide] h1')?.textContent === 'Twice'");
  const guide = await page.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(new URL('../sources/guide.png', import.meta.url), Buffer.from(guide.data, 'base64'));
  await page.eval(`(() => {
    workbench.open('settings');
    document.querySelector('[name=train]').checked = true;
    document.querySelector('[data-inspect]').click();
  })()`);
  await page.waitFor("workbench.S.outputs.has('rv32')");
  console.log(await page.eval(`(async () => {
    const w = workbench;
    w.open('passes');
    const i = w.steps('twice').findIndex(entry => entry.ir?.ir === 'tjs');
    document.querySelector('[data-step="' + i + '"]').click();
    const line = w.steps('twice')[i].ir.lines.find(l => l.loc && l.lineage?.rows.some(r => r.ir === 'ign'));
    w.open('lineage');
    await w.select('tjs','twice',line.ref);
    return {
      offsets: [...document.querySelectorAll('.ir-mnemonic')].map(el => [el.textContent, el.getBoundingClientRect().x]),
      trail: document.querySelector('.ir-trail')?.textContent,
      source: w.S.lineage.rows.some(r => r.ir === 'source' && r.how.startsWith('main.js:2:')),
    };
  })()`));
  await page.eval(`(async () => {
    const w = workbench;
    w.open('output');
    const i = w.steps('twice').findIndex(s => s.ir?.ir === 'mid' && s.ir.lines.some(l => l.text.includes('f64.add')));
    if (i >= 0) {
      w.S.step.set('twice', i);
      w.emit('step');
      await w.select('mid','twice',w.steps('twice')[i].ir.lines.find(l => l.text.includes('f64.add')).ref);
    }
  })()`);
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(new URL('../sources/listing.png', import.meta.url), Buffer.from(data, 'base64'));
} finally {
  await browser.close();
}
