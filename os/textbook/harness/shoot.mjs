// harness/shoot.mjs — open the built reader in Chrome at desk and phone sizes, click through, report errors, screenshot.
//   node harness/shoot.mjs [chapter …]
import { chromium } from 'playwright';
import fs from 'fs';
const url = new URL('../dist/index.html', import.meta.url).href;
const chs = process.argv.slice(2).length ? process.argv.slice(2) : ['0', '1'];
fs.mkdirSync('harness/_shots', { recursive: true });
const browser = await chromium.launch();
let problems = 0;
for (const [w, h, scheme] of [[1440, 900, 'light'], [1440, 900, 'dark'], [390, 844, 'light']]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2, colorScheme: scheme });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  for (const ch of chs) {
    await page.goto(`${url}#ch${ch}`); await page.waitForTimeout(400);
    await page.screenshot({ path: `harness/_shots/${w}-${scheme}-ch${ch}.png` });
    // every lab link: sketches open, references open
    const nLinks = (await page.$$('a[data-lab]')).length;
    for (let i = 0; i < nLinks && w >= 760; i++) {
      if (!(await page.evaluate((c) => location.hash.startsWith(`#ch${c}`) || location.hash === `#ch${c}`, ch))) { await page.goto(`${url}#ch${ch}`); await page.waitForTimeout(200); }
      const a = (await page.$$('a[data-lab]'))[i]; if (!a) continue;
      try { await a.evaluate((el) => el.scrollIntoView()); await a.click({ timeout: 3000 }); await page.waitForTimeout(60); }
      catch (e) { problems++; console.log(`ch${ch} link ${i} (${await a.evaluate((el) => el.getAttribute('href')).catch(() => '?')}): ${e.message.split('\n')[0]}`); }
    }
    await page.goto(`${url}#ch${ch}`); await page.waitForTimeout(200);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    if (sw > w) { problems++; console.log(`${w}: page is ${sw} px wide`); }
    // walkthroughs step
    for (const f of await page.$$('figure.walk')) { const n = await f.$('[data-w=next]'); if (n) { await f.evaluate((el) => el.scrollIntoView()); await n.click(); } }
    await page.screenshot({ path: `harness/_shots/${w}-${scheme}-ch${ch}-after.png` });
  }
  if (w < 760) { await page.click('.benchbtn'); await page.waitForTimeout(300); await page.screenshot({ path: `harness/_shots/${w}-${scheme}-bench.png` }); }
  // the canvas backing store is its displayed size × devicePixelRatio
  const cv = await page.evaluate(() => { const c = document.querySelector('#bench canvas'); const r = c.getBoundingClientRect(); return { bw: c.width, cw: r.width, dpr: devicePixelRatio }; });
  if (Math.abs(cv.bw - cv.cw * cv.dpr) > 2 && w >= 760) { problems++; console.log(`${w}: canvas backing ${cv.bw} for ${cv.cw} css px at ${cv.dpr}x`); }
  for (const e of errors) { problems++; console.log(`${w} ${scheme}: ${e}`); }
  await page.close();
}
await browser.close();
console.log(`${problems} problems`);
process.exit(problems ? 1 : 0);
