// Run from the repository root through the ticket's browser/lab-graphs Gate suite.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Browser, type Page } from '../../../../../../apps/workbench/build/cdp.ts';

// The existing Lab browser suite's page readiness budget. All transitions wait for state.
const readyMs = 60_000;
const browser = await Browser.launch();

async function inspect(page: Page, project: string, target: string) {
  const id = JSON.stringify(project);
  const result = await page.eval(`(async () => {
    const w = workbench;
    await w.openProject(${id}, { quiet: true, layout: false });
    const summary = await w.compile();
    if (!summary?.ok) throw Error(JSON.stringify(summary?.diagnostics));
    const out = await w.output(${JSON.stringify(target)});
    return out?.target;
  })()`);
  assert.equal(result, target, project);
}

async function graph(page: Page, expand: string) {
  await page.eval("workbench.open('graph')");
  await page.waitFor("document.querySelectorAll('.graph-node').length === workbench.S.summary.graph.stages.length", readyMs);
  const result = await page.eval<Record<string, number>>(`(() => {
    const s = workbench.S, rows = document.querySelectorAll('.graph-node');
    const counts = {};
    for (const [i, stage] of s.summary.graph.stages.entries()) {
      const row = rows[i];
      const check = (selector, expected) => {
        const text = row.querySelector(selector)?.textContent;
        if (text !== expected) throw Error(stage.name + ' ' + selector + ' expected ' + expected + ', got ' + text);
      };
      check('strong', stage.name);
      check('small', (stage.assigned ? 'assigned · ' : '') + (stage.runs ? stage.runs + '×' : 'unrun'));
      check('summary span', stage.dependencies.length ? '← ' + stage.dependencies.join(', ') : 'input');
      if (stage.label) check('summary b', stage.label);
      if (stage.name === ${JSON.stringify(expand)}) {
        if (!row.open) row.querySelector('summary').click();
        if (!row.open || !stage.help.summary) throw Error('No help for ' + stage.name);
        check('p', stage.help.summary);
      }
      counts[stage.name] = stage.runs;
    }
    return counts;
  })()`);
  assert.ok(Object.hasOwn(result, expand), 'Missing graph stage ' + expand);
  return result;
}

async function changeRoute(page: Page, route: string) {
  await page.eval("workbench.open('experiment')");
  await page.waitFor("!!document.querySelector('[data-options] select[name=route]')", readyMs);
  const previous = await page.eval<number>(`(() => {
    const field = document.querySelector('[data-options] select[name=route]');
    const id = workbench.S.runId;
    field.value = ${JSON.stringify(route)};
    if (!field.value) throw Error('Missing option ' + ${JSON.stringify(route)});
    field.form.querySelector('button').click();
    return id;
  })()`);
  await page.waitFor(`!workbench.compiling && !workbench.outputWait.size && workbench.S.runId > ${previous} && (workbench.S.outputs.has('inspect') || workbench.S.summary?.ok === false)`, readyMs);
  assert.equal(await page.eval("workbench.S.outputs.get('inspect')?.experiment.controls.find(c => c.name === 'route').value"), route);
}

async function run(page: Page, project: string, route: string) {
  await page.eval("workbench.open('run')");
  await page.waitFor("!!document.querySelector('.runview [data-run]:enabled')", readyMs);
  await page.eval("document.querySelector('.runview [data-run]').click()");
  await page.waitFor("document.querySelector('.runview .term-out').textContent.includes('[exit ')", readyMs);
  const term = await page.eval<{ text: string; stdout: string }>(`(() => {
    const box = document.querySelector('.runview .term-out');
    return { text: box.textContent, stdout: box.querySelector('span:not(.dim):not(.bad)')?.textContent };
  })()`);
  assert.match(term.text, /\[exit 0\]/, term.text);
  const execution = JSON.parse(term.stdout);
  assert.equal(execution.route, route);
  const value = execution.result;
  switch (project) {
    case 'scheme': assert.equal(String(value), '42'); break;
    case 'common-lisp': assert.deepEqual(value.values.map(String), ['42', ':OK', '21']); break;
    case 'elixir': assert.deepEqual(route === 'ex' ? value : value.value, ['integer', '42']); break;
    case 'halide':
      if (route === 'plan') assert.ok(value.loops);
      else assert.deepEqual(value.pixels, [63,72,81,108,117,126,153,162,171]);
      break;
    case 'minikanren':
      assert.deepEqual(value.answers, [['red'], ['blue']]);
      assert.equal(value.stopped, 'limit');
      break;
  }
  console.log(project, route, 'Run succeeded', execution.engine);
}

async function languages(page: Page) {
  const routes = {
    scheme: ['direct', 'checked'],
    'common-lisp': ['mid'],
    elixir: ['ex', 'mid'],
    halide: ['direct', 'plan', 'mid'],
    minikanren: ['specialized', 'checked'],
  };
  for (const [project, names] of Object.entries(routes)) {
    await inspect(page, project, 'inspect');
    for (const [index, route] of names.entries()) {
      if (index) await changeRoute(page, route);
      const runs = await graph(page, route);
      assert.equal(runs[route], 1, project + ' ' + route);
      if (project === 'scheme') {
        assert.equal(runs.L3, route === 'checked' ? 1 : 0);
        assert.equal(runs.direct, route === 'direct' ? 1 : 0);
      }
      if (project === 'halide' || project === 'elixir') assert.equal(runs.mid, route === 'mid' ? 1 : 0);
      if (project === 'minikanren') assert.equal(runs.specialized, route === 'specialized' ? 1 : 0);
      await run(page, project, route);
      assert.deepEqual(await graph(page, route), runs, 'Run changed the compiler graph');
    }
  }
}

try {
  for (const kind of ['languages', 'typed', 'js']) {
    const page = await browser.newPage();
    try {
      await page.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false });
      await page.goto(pathToFileURL(resolve('apps/workbench/dist/workbench-' + kind + '.html')).href);
      await page.waitFor('window.workbench?.S.project && workbench.targets.length', readyMs);
      if (kind === 'languages') await languages(page);
      else {
        const typed = kind === 'typed';
        await inspect(page, typed ? 'constants' : 'twice', typed ? 'rv32' : 'x64');
        const runs = await graph(page, 'optimized');
        assert.ok(runs.optimized > 0);
        assert.ok(runs[typed ? 'image' : 'linked'] > 0);
        console.log(kind, 'Graph', runs);
      }
      assert.deepEqual(page.console.filter(e => e.type === 'exception' || e.type === 'error'), []);
    } catch (error) {
      console.error(kind, page.console.slice(-10));
      throw error;
    }
  }
} finally {
  await browser.close();
}
