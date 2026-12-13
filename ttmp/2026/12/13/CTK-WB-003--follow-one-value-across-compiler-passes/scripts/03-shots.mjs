// Drive the IR view with real clicks and keys in Chromium, and save what it looks like.
// From the repository root, after `npm run build -w apps/workbench -- --js`. Argument: the output prefix in sources/.
import { Browser } from '../../../../../../apps/workbench/build/cdp.ts';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';

const prefix = process.argv[2] ?? 'after';
const only = process.argv[3];
const browser = await Browser.launch();
try {
  const page = await browser.newPage();
  const size = (width, height) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const shot = async name => {
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(new URL(`../sources/${prefix}-${name}.png`, import.meta.url), Buffer.from(data, 'base64'));
  };
  const key = async (k, o = {}) => {
    const text = k.length === 1 ? { text: k } : {};
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, ...text, ...(k === 'Enter' ? { text: '\r', windowsVirtualKeyCode: 13 } : {}), ...o });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k });
  };
  const keys = async (...ks) => { for (const k of ks) await key(k); };
  const click = async js => {
    const r = await page.eval(`(() => { const e = ${js}; const r = e.getBoundingClientRect(); return { x: r.x + Math.min(60, r.width / 2), y: r.y + r.height / 2 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
  };
  const row = text => `[...document.querySelectorAll('.irview .vl-row')].find(r => r.textContent.replace(/\\s+/g, ' ').includes(${JSON.stringify(text)}))`;
  const state = () => page.eval(`(() => { const w = workbench, i = w.stepIndex(w.S.fn), s = w.steps(w.S.fn)[i], v = document.querySelector('.irview .vl'); return JSON.stringify({ step: i + ' ' + s.group + '/' + s.stage, sel: w.S.sel && w.S.sel.ref, focus: document.activeElement.className || document.activeElement.tagName, in: w.dock.focused(), what: document.querySelector('.ir-what')?.innerText, why: document.querySelector('.ir-why')?.innerText, path: [...document.querySelectorAll('.ir-chip')].map(c => c.innerText.replace(/\\s+/g, ' ')).join(' > ') }); })()`);
  const open = async (id, train = true) => {
    await page.eval(`workbench.openProject('${id}', { quiet: true }).then(() => 1)`);
    await page.eval(`(() => { workbench.open('settings'); document.querySelector('[name=train]').checked = ${train}; document.querySelector('[data-inspect]').click(); })()`);
    await page.waitFor("workbench.S.outputs.has('rv32') && !workbench.S.busy", 300000);
  };
  const stage = name => page.eval(`(() => { const w = workbench; w.goTo(w.S.fn, w.steps(w.S.fn).findIndex(s => s.ir && s.group + '/' + s.stage === '${name}')); })()`);
  await size(1440, 900);
  await page.goto(pathToFileURL(resolve('apps/workbench/dist/workbench-js.html')).href + '#twice');
  await page.waitFor('window.workbench?.S.project && workbench.targets.length');

  if (!only || only === 'gcd') {
    await open('gcd');
    await stage('mid/lower');
    await shot('gcd-none');
    await click(row('f64.eq %4, %10'));
    console.log('click f64.eq', await state());
    await keys('c', ']');
    console.log('c ]', await state());
    await keys(']');
    console.log(']', await state());
    await shot('gcd-compare');
    await keys('u');
    await shot('gcd-only');
    await keys('u', 'c');
    await shot('gcd-listing');
    await keys('Enter');
    console.log('Enter', await state());
    await keys('Escape');
    console.log('Escape', await state());
    await keys('}', '}');
    console.log('} }', await state());
    await keys('c');
    await shot('gcd-rv32');
    await page.eval("workbench.open('passes')");
    await shot('gcd-passes');
    await page.eval("document.querySelector('#themeTog').click()");
    await shot('gcd-dark');
    await page.eval("document.querySelector('#themeTog').click()");
  }
  if (!only || only === 'stack') {
    await open('stack');
    await stage('mid/simplify');
    await page.eval("workbench.S.diff || document.querySelector('[data-mode=diff]').click()");
    await page.eval("document.querySelector('.irview .vl').focus()");
    await keys('n', 'n', 'n');
    console.log('stack n n n', await state());
    await shot('stack-compare');
    const t = await page.eval(`(() => { const t0 = performance.now(); const b = []; for (let i = 0; i < 10; i++) { const t = performance.now(); document.querySelector('[data-focus=next]').click(); b.push(Math.round(performance.now() - t)); } return b; })()`);
    console.log('ms per step', JSON.stringify(t));
    console.log(await state());
  }
  if (!only || only === 'narrow') {
    await size(700, 900);
    await open('twice');
    await page.eval("workbench.open('ir')");
    await stage('rv32/rv32-f64');
    await page.eval("workbench.S.diff || document.querySelector('[data-mode=diff]').click()");
    await click(row('__adddf3'));
    console.log('narrow', await state());
    await shot('narrow');
  }
} finally {
  await browser.close();
}
