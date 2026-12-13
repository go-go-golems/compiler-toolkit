// The same question on the page as it was before this ticket: why does gcd's comparison read %35 after simplify?
// Argument: the workbench-js.html built from 48152d9.
import { Browser } from '../../../../../../apps/workbench/build/cdp.ts';
import { pathToFileURL } from 'node:url';

const browser = await Browser.launch();
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(process.argv[2]).href + '#gcd');
  await page.waitFor('window.workbench?.S.project && workbench.targets.length');
  await page.eval(`(() => { workbench.open('settings'); document.querySelector('[name=train]').checked = true; document.querySelector('[data-inspect]').click(); })()`);
  await page.waitFor("workbench.S.outputs.has('rv32') && !workbench.S.busy", 300000);
  const act = async (what, js) => {
    await page.eval(js);
    console.log(`- ${what}\n    ${await page.eval("(document.querySelector('.related')?.innerText ?? 'no selection').replace(/\\n+/g, ' | ').slice(0, 420)")}`);
  };
  const row = t => `[...document.querySelectorAll('.vl-row')].find(r => r.textContent.replace(/\\s+/g, ' ').includes(${JSON.stringify(t)})).click()`;
  const pick = k => `(() => { const s = document.querySelector('[data-steppick]'); s.value = ${k}; s.dispatchEvent(new Event('change')); })()`;
  await act('choose step 2, mid/lower', pick(2));
  await act('click the comparison', row('f64.eq %4, %10'));
  await act('next change (inline)', "document.querySelector('[data-next]').click()");
  await act('next change (simplify)', "document.querySelector('[data-next]').click()");
  await act('diff', "document.querySelector('[data-mode=diff]').click()");
  await act('click the comparison again', row('f64.eq %4, %35'));
  await act('click %35', row('%35 = f64.const'));
  await act('previous change', "document.querySelector('[data-prev]').click()");
  await act('IR', "document.querySelector('[data-mode=ir]').click()");
  await act('click %10', row('%10 = f64.convert_i32_s'));
} finally {
  await browser.close();
}
