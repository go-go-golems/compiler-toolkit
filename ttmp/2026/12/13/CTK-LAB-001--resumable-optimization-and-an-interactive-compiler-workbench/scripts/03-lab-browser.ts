// Run through the ticket's browser/lab-js or browser/lab-typed suites from the repository root.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Browser } from '../../../../../../apps/workbench/build/cdp.ts';

const lang = process.argv[2];
const js = lang === 'js';
const example = js ? 'hot-call' : 'constants';
const browser = await Browser.launch();
const page = await browser.newPage();
const evaluate = (script: string) => page.eval(`(async () => {
  const w = workbench, s = w.S, q = sel => document.querySelector(sel), run = () => s.outputs.get(s.target)?.experiment;
  ${script}
})()`);
const wait = (condition: string) => page.waitFor(`(() => { const w = workbench, s = w.S, run = () => s.outputs.get(s.target)?.experiment; return !w.compiling && !w.outputWait.size && (${condition}) })()`, 60000);
const shot = async (suffix: string) => {
  await page.eval('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(new URL(`../sources/ui-${lang}-${suffix}.png`, import.meta.url), Buffer.from(data, 'base64'));
};
try {
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false });
  await page.goto(`file://${resolve('apps/workbench/dist/workbench-' + lang + '.html')}#${example}`);
  await page.waitFor('window.workbench?.S.project && workbench.targets.length', 60000);
  await evaluate("q('#labBtn').click()");
  await wait('s.outputs.has(s.target)');
  console.log('opened', await evaluate('return [s.fn, s.target, run()?.passes]'));
  if (js) {
    await evaluate("q('[data-train]').click()");
    await wait("run()?.trained");
  }
  const slot = await evaluate(js ? "return run().passes.find(p => p.id === 'tjs.inline').id" : "return run().passes.filter(p => p.name === 'fold')[1].id");
  const select = (id: unknown) => evaluate(`q('[data-occurrence="' + ${JSON.stringify(id)} + '"]').click()`);
  await select(slot);
  console.log('pass', slot, await evaluate('return [s.fn,s.boundary,run().decisions?.length,run().allocations?.registers?.length]'));
  assert.ok(await evaluate('return s.boundary && s.diff'));
  await shot('compare');
  const training = js && await evaluate('return run().allocations.training.id');
  const previous = await evaluate("q('[data-lab-pin]').click(); return s.runId");
  if (js) await evaluate("q('[data-options] [name=maxCallee]').value = 0; q('[data-options] button').click()");
  else await evaluate("q('[data-toggle]').click()");
  await wait(`s.runId > ${previous} && run()`);
  console.log('edited', await evaluate('return [s.boundary, run().passes.map(p=>[p.id,p.status]), run().decisions?.slice(0, 2)]'));
  assert.ok(await evaluate("return s.baseline?.runId !== s.runId && q('.ir-note')?.textContent.includes('matched by text')"));
  if (js) assert.ok(await evaluate("return run().decisions.some(d => d.occurrence === 'tjs.inline' && d.facts.maxCallee === 0)"));
  else assert.ok(await evaluate(`return run().passes.find(p => p.id === ${JSON.stringify(slot)}).status === 'disabled' && run().passes.some(p=>p.status==='reused')`));
  if (js) assert.ok(await evaluate("q('[data-decision]').click(); return q('.ir-inspect').textContent.includes('callee too large')"));
  await shot('edited');
  if (js) assert.equal(await evaluate('return run().allocations.training.id'), training);
  const line = js ? 7 : 3;
  if (!js) assert.ok(await evaluate("return !!q('.vl-row.mapped .tk-k')"));
  if (js) await evaluate("q('[data-origin]').click()");
  else await evaluate(`q('.vl-row.mapped[data-i="${line - 1}"]').click()`);
  assert.equal(await evaluate('return s.loc?.line'), line);
  const follow = async () => {
    const matches = await evaluate("return q('[data-matches]')?.options.length");
    assert.ok(matches);
    console.log('source line', line, matches, 'matches');
    await evaluate("q('[data-follow]').click()");
    console.log('followed', await evaluate("return [s.target,s.follow?.fn,s.loc?.line,w.code()?.lines]"));
    assert.ok(await evaluate("return w.code()?.lines.length && !!q('.vl-row.mine')"));
  };
  await follow();
  await evaluate("w.open('allocations')");
  await shot('allocation');
  assert.ok(await evaluate('return run().allocations?.registers?.length'));
  if (await evaluate("return !!q('[data-interval]')")) {
    await evaluate("q('[data-interval]').click()");
    assert.ok(await evaluate("return !!q('.lab-interval.overlap')"));
  }
  if (js) {
    for (const target of ['x64', 'a64']) {
      await evaluate(`w.setTarget('${target}'); await w.output('${target}');`);
      await wait('s.outputs.has(s.target)');
      assert.equal(await evaluate('return s.target'), target);
      await evaluate(`q('.vl-row.mapped[data-i="${line - 1}"]').click()`);
      await follow();
    }
  } else {
    const before = await evaluate("q('[data-toggle]').click(); return s.runId");
    await wait(`s.runId > ${before} && run()`);
    assert.ok(await evaluate(`return s.boundary?.occurrence === ${JSON.stringify(slot)} && run().passes.every(p=>p.status !== 'disabled')`));
    for (const plan of ['r0', 'O1']) {
      const id = await evaluate(`q('[data-options] select').value = '${plan}'; q('[data-options] button').click(); return s.runId`);
      await wait(`s.runId > ${id} && run()`);
      assert.equal(await evaluate("return q('[data-options] select').value"), plan);
      assert.equal(await evaluate("return run().passes.length > 0"), plan !== 'r0');
      assert.ok(await evaluate("return run().passes.every(p => p.status !== 'disabled')"));
    }
  }
  assert.ok(await evaluate("const id=s.runId, pending=w.compile(); s.rev.edit(); return (await pending) === null && s.runId === id"));
  assert.ok(await evaluate("await w.cancel(); return !!(s.baseline && q('.ir-pin'))"));
  if (!js) {
    await evaluate("await w.openProject('regalloc-lab'); await w.compile(); await w.output(s.target); w.open('allocations')");
    await wait('run()');
    console.log('allocation stats', await evaluate('return run().allocations.registers.map(r=>[r.fn,r.stats,r.intervals.length])'));
    assert.ok(await evaluate("return !s.baseline && run().allocations.registers.find(r=>r.fn === 'accum').intervals.some(i=>i.crossesCall)"));
    assert.ok(await evaluate("q('[data-interval]').click(); return document.querySelectorAll('.lab-interval.overlap').length > 1"));
    await shot('registers');
  }
  console.log('Lab comparison and allocation checks passed', browser.peakMemory().filter(p => p.type === 'renderer'));
} catch (error) {
  console.error(await evaluate(`return [s.busy,s.console.slice(-4),document.body.textContent.slice(0,1200)]`).catch(String));
  await shot('failure');
  throw error;
} finally {
  const errors = page.console.filter(c => ['exception', 'error', 'log-error'].includes(c.type));
  if (errors.length) console.error(errors);
  await browser.close();
  assert.equal(errors.length, 0);
}
