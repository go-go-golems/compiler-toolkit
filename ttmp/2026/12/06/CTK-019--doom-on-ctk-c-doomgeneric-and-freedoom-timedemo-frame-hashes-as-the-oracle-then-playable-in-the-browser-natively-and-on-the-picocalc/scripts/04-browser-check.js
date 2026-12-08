// 04-browser-check.js — the D3 check of the browser host, as run through the Playwright MCP's browser_run_code (the
// function below, given Playwright's `page`). Start the server first (it builds doom.wasm):
//   node --conditions=ctk-source --stack-size=4000 apps/c/realworld/doom/web/serve.ts
// Checks: Doom starts on E1M1 (gamestate 0 = GS_LEVEL), holding ArrowUp moves the player, ArrowLeft turns, Control
// fires (the ammo counter drops; seen on the screenshot), Escape opens the menu, ~35 tics/s; then a timedemo
// (freedoom2 DEMO1) runs to Doom's "timed" line. Screenshots go to Playwright's output directory.
async (page) => {
  await page.setViewportSize({ width: 1000, height: 820 });
  await page.goto('http://127.0.0.1:8019/?iwad=freedoom1.wad&warp=1+1&skill=3');
  await page.waitForFunction(() => window.doom && window.doom.game && window.doom.game().gamestate === 0 && window.doom.game().gametic > 70, null, { timeout: 20000 });
  const g0 = await page.evaluate(() => window.doom.game());
  await page.screenshot({ path: '.playwright-mcp/doom-browser-e1m1-start.png' });
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(1000);
  await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(200);
  const g1 = await page.evaluate(() => window.doom.game());
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(500);
  await page.keyboard.up('ArrowLeft');
  await page.waitForTimeout(200);
  const g2 = await page.evaluate(() => window.doom.game());
  await page.keyboard.down('Control');
  await page.waitForTimeout(300);
  await page.keyboard.up('Control');
  await page.waitForTimeout(2000);
  const r = await page.evaluate(() => ({ game: window.doom.game(), ticRate: window.doom.ticRate, frames: window.doom.frames, exited: window.doom.exited }));
  await page.screenshot({ path: '.playwright-mcp/doom-browser-e1m1-moved.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.screenshot({ path: '.playwright-mcp/doom-browser-menu.png' });
  await page.keyboard.press('Escape');
  if (!(g1.x !== g0.x && g2.angle !== g1.angle && r.ticRate > 33 && r.ticRate < 37 && r.exited === null)) throw new Error(JSON.stringify({ g0, g1, g2, r }));
  await page.goto('http://127.0.0.1:8019/?iwad=freedoom2.wad&timedemo=demo1');
  await page.waitForFunction(() => window.doom && window.doom.exited !== null, null, { timeout: 120000 });
  const td = await page.evaluate(() => ({ exited: window.doom.exited, frames: window.doom.frames, ms: window.doom.timedemoMs, status: document.getElementById('status').textContent }));
  if (td.exited !== 255 || !td.status.includes('timed 2664 gametics')) throw new Error(JSON.stringify(td));
  return { g0, g1, g2, r, td };
}
