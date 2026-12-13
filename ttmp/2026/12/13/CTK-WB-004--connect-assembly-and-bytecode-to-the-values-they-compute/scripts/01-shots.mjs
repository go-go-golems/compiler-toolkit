// Screenshots of the Output view: node --conditions=ctk-source 01-shots.mjs OUTDIR [theme]
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Browser } from '../../../../../../apps/workbench/build/cdp.ts';
const out = resolve(process.argv[2]);
const root = resolve(import.meta.dirname, '../../../../../..');
const b = await Browser.launch();
const p = await b.newPage();
await p.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false });
await p.goto(`file://${root}/apps/workbench/dist/workbench-js.html#gcd`);
await p.waitFor('window.workbench?.S.project && workbench.targets.length', 60000);
const shot = async name => {
  await new Promise(r => setTimeout(r, 250));
  const { data } = await p.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, name + '.png'), Buffer.from(data, 'base64'));
};
await p.eval(`(async () => { const w = workbench; document.documentElement.dataset.theme = '${process.argv[3] ?? 'light'}'; w.S.project.spec.compile.options.train = true; w.setTarget('rv32'); w.open('output'); await w.compile(); await w.output('rv32'); w.open('ir'); w.open('output'); return 1; })()`);
const pickMid = re => p.eval(`(() => { const w = workbench, c = w.changes('gcd').find(x => x.snap.ir === 'mid'); const line = c.snap.lines.findIndex(l => ${re}.test(l.text)); w.goTo('gcd', c.step); w.follow('gcd', c.snap, line); return [c.snap.lines[line].text, w.code().main, w.code().lines.map(l => w.S.outputs.get('rv32').text.split('\\n')[l])]; })()`);
console.log(JSON.stringify(await pickMid(/f64\.eq/)));
await shot('gcd-rv32');
for (const t of ['x64', 'a64', 'bytecode']) {
  await p.eval(`(async () => { workbench.setTarget('${t}'); await workbench.output('${t}'); return 1; })()`);
  await shot('gcd-' + t);
}
console.log(await p.eval("[...document.querySelectorAll('.fail')].map(e => e.textContent.slice(0, 300)).join()"));
await b.close();
