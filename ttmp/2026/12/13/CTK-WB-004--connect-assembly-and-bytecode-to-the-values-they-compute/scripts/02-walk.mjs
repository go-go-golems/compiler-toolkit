// Read code by keyboard (gcd), in the C workbench (loops) and in the largest trace: node --conditions=ctk-source 02-walk.mjs OUTDIR [stack.json]
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Browser } from '../../../../../../apps/workbench/build/cdp.ts';
const out = resolve(process.argv[2]);
const dist = `file://${resolve(import.meta.dirname, '../../../../../..')}/apps/workbench/dist/`;
const b = await Browser.launch();
const open = async (url, width = 1500) => {
  const p = await b.newPage();
  await p.send('Emulation.setDeviceMetricsOverride', { width, height: 950, deviceScaleFactor: 1, mobile: false });
  await p.goto(dist + url);
  await p.waitFor('window.workbench?.S.project && workbench.targets.length', 60000);
  return p;
};
const shot = async (p, name) => {
  await new Promise(r => setTimeout(r, 250));
  writeFileSync(join(out, name + '.png'), Buffer.from((await p.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
};
const press = async (p, ...keys) => {
  for (const key of keys) {
    const text = key === 'Enter' ? { text: '\r', windowsVirtualKeyCode: 13 } : key.length === 1 ? { text: key } : {};
    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key, ...text });
    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key });
  }
};
const strip = p => p.eval("document.querySelector('.outputview .ir-inspect').innerText.replace(/\\s+/g, ' ') + ' || focus ' + workbench.dock.focused() + ' || sel ' + (workbench.S.sel?.ref ?? '-') + ' || marked ' + document.querySelectorAll('.outputview .mine').length");
const fails = p => p.eval("[...document.querySelectorAll('.fail, .outputview .bad')].map(e => e.textContent.slice(0, 200)).join()");

let p = await open('workbench-js.html#gcd');
await p.eval(`(async () => { const w = workbench; w.S.project.spec.compile.options.train = true; w.setTarget('rv32'); w.open('output'); await w.compile(); await w.output('rv32'); w.open('ir'); w.open('output'); const c = w.changes('gcd').find(x => x.snap.ir === 'mid'); w.goTo('gcd', c.step); w.follow('gcd', c.snap, c.snap.lines.findIndex(l => /f64\\.eq/.test(l.text))); w.dock.focus('output'); return 1; })()`);
console.log('followed', await strip(p));
for (const k of ['ArrowDown', 'Enter', 'ArrowDown', 'ArrowDown', 'Home', 'ArrowDown', 'n', 'i']) { await press(p, k); console.log(k.padEnd(9), await strip(p)); }
await press(p, 'o'); console.log('o        ', await strip(p));
await p.eval("workbench.dock.focus('output')");
await press(p, 'ArrowDown');
await shot(p, 'gcd-branch');
console.log('fails', await fails(p));

p = await open('workbench.html#loops');
await p.eval(`(async () => { const w = workbench; await w.openProject('loops', { quiet: true }); w.setTarget('rv32'); await w.compile(); await w.output('rv32'); w.open('ir'); w.open('output'); return 1; })()`, 120000);
console.log('C', await p.eval(`(() => { const w = workbench, fns = Object.keys(w.S.outputs.get('rv32').trace.functions); const tried = []; for (const fn of fns) { const c = w.changes(fn).filter(x => x.snap.ir === 'mid'); const s = c[0]?.snap; if (!s) continue; const k = s.lines.findIndex(l => /i32\\.(mul|add)/.test(l.text)); if (k < 0) continue; w.S.fn = fn; w.emit('fn'); w.follow(fn, s, k); tried.push(fn + ' ' + s.lines[k].text.trim() + ' → ' + JSON.stringify(w.code()?.lines.map(l => w.S.outputs.get('rv32').text.split('\\n')[l].trim()))); } return tried.join('\\n  '); })()`));
await shot(p, 'c-rv32');
console.log('wasm', await p.eval(`(async () => { workbench.setTarget('wasm'); await workbench.output('wasm'); return document.querySelector('.outputview .vl').innerText.slice(0, 160); })()`));
await shot(p, 'c-wasm');
console.log('fails', await fails(p));

if (process.argv[3]) {
  p = await open('workbench-js.html#twice');
  await p.eval("workbench.open('settings')");
  const { root } = await p.send('DOM.getDocument', { depth: 1 });
  const { nodeId } = await p.send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-import]' });
  await p.send('DOM.setFileInputFiles', { nodeId, files: [process.argv[3]] });
  await p.waitFor('workbench.S.captured', 60000);
  console.log('stack', await p.eval(`(() => { const w = workbench; w.S.fn = 'evaluate'; w.emit('fn'); w.open('ir'); w.open('output'); const c = w.changes('evaluate').find(x => x.snap.ir === 'mid'); const t0 = performance.now(); w.follow('evaluate', c.snap, c.snap.lines.findIndex(l => /f64\\.add/.test(l.text))); const t1 = performance.now(); const o = w.S.outputs.get('rv32'), L = o.text.split('\\n'); const ms = []; const list = document.querySelector('.outputview .vl'); for (let i = 0; i < 40; i++) { const t = performance.now(); list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); ms.push(Math.round(performance.now() - t)); } return 'follow ' + Math.round(t1 - t0) + ' ms, lines ' + JSON.stringify(w.code().lines.map(l => L[l].trim())) + ', 40 arrows ' + ms.join(' '); })()`));
  await shot(p, 'stack');
  console.log('fails', await fails(p));
}
await b.close();
