// build/smoke.ts — `npm run smoke -w apps/workbench`: the built page (npm run build -- --full --core first) in headless
// Chromium, served (build/serve.ts) and from file://. In each: compile and run the hello example; compile Doom and run
// frames (served: the WAD from beside the page; from file://: workbench-full.html's own copy); compile SQLite and run
// a query in its console; open the x86-64 output. Exceptions, CSP violations and console errors fail it. Not in the
// gate (it needs Chromium: build/cdp.ts finds Playwright's).
//
//   node --conditions=ctk-source build/smoke.ts [--js] [--only served|file] [--skip doom,sqlite,core]
// With workbench-core.html built (--core), it also opens that page from file://, compiles and runs hello.

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser } from './cdp.ts';
import type { Page } from './cdp.ts';
import { serve } from './serve.ts';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const argv = process.argv.slice(2);
const js = argv.includes('--js');
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : null;
const skip = new Set(argv.includes('--skip') ? argv[argv.indexOf('--skip') + 1].split(',') : []);

let failures = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures++;
};

/** open a project, compile it; the summary's gist */
async function compile(page: Page, id: string): Promise<{ ok: boolean; ms: number; fns: number; err?: string }> {
  await page.eval(`workbench.openProject(${JSON.stringify(id)}, { quiet: true, layout: false }).then(() => 1)`);
  return page.eval(`workbench.compile().then(s => ({ ok: s.ok, ms: s.ms, fns: s.functions.length, err: s.ok ? undefined : JSON.stringify(s.diagnostics.slice(0, 2)) }))`, 300000);
}
/** click the Run view's Run button */
async function run(page: Page): Promise<void> {
  await page.eval(`(workbench.open('run'), document.querySelector('.runview [data-run]').click(), 1)`);
}
const termText = (page: Page) => page.eval<string>(`document.querySelector('.runview .term-out')?.textContent ?? ''`);

let fixture: string | undefined;

function jsCapture(): string {
  if (fixture) return fixture;
  const dir = mkdtempSync(join(tmpdir(), 'ctk-wb-smoke-'));
  try {
    const dest = join(dir, 'twice.json');
    execFileSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', 'build/capture.ts', ':twice', dest, '--train']);
    const data = JSON.parse(readFileSync(dest, 'utf8'));
    data.source = '<img id="injected" src="x">'; // neither JS nor HTML may run
    data.assembly.trace.functions.twice[0].stage = data.source;
    return fixture = JSON.stringify(data);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function inspectCapture(label: string, page: Page): Promise<void> {
  await page.eval(`(() => {
    workbench.open('settings');
    const input = document.querySelector('[data-import]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(jsCapture())}], 'capture.json'));
    input.files = transfer.files;
    window.connectBeforeImport = workbench.connection;
    workbench.connection = () => { throw Error('worker request from capture'); };
    input.dispatchEvent(new Event('change'));
  })()`);
  await page.waitFor('workbench.S.captured', 60000);
  check(await page.eval(`(async () => {
    const w = workbench;
    const steps = w.steps('twice');
    const i = steps.findIndex(s => s.ir?.ir === 'tjs');
    w.S.step.set('twice', i);
    w.emit('step');
    const line = steps[i].ir.lines.find(l => l.lineage && l.loc);
    w.select(line.ref);
    const ok = w.S.lineage?.ref === line.ref && document.querySelector('[data-jump]')?.value === 'twice' &&
      document.querySelector('[data-scope=function]')?.classList.contains('on') &&
      document.querySelector('.asm-comment')?.textContent.includes('twice#direct') &&
      w.path().filter(p => p.line !== undefined).length > 5 && document.querySelectorAll('.ir-chip').length > 2 &&
      !document.querySelector('.ir-note').textContent.includes('matched by text') &&
      document.querySelector('#compileBtn').disabled && await w.compile() === null && w.targets.length === 2;
    w.open('run');
    w.open('source');
    w.open('passes');
    w.setTarget('bytecode');
    const result = ok && !document.querySelector('#injected, [data-run]') &&
      !('program' in await w.output('bytecode')) && w.steps('twice').every(s => s.ir?.ir !== 'tjs');
    w.connection = window.connectBeforeImport;
    await w.openProject('twice', { quiet: true, layout: false });
    return result && !w.S.captured && w.S.project.read('main.js') === 'return 17' && !w.S.summary;
  })()`), `${label}: Node capture, recorded lineage, inert source and return to live edits`);
}

/** real keys, so focus and default actions count */
async function keys(page: Page, ...names: string[]): Promise<void> {
  for (const key of names) {
    const text = key === 'Enter' ? { text: '\r', windowsVirtualKeyCode: 13 } : key.length === 1 ? { text: key } : {};
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key, ...text });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key });
  }
}

/** the addition of twice, followed through the passes with the keyboard alone (rv32, profiled) */
async function followValue(label: string, page: Page): Promise<void> {
  const state = () => page.eval<{ stage: string; op: string; y: number; view: string | null; listed: boolean; what: string; why: string; sel: string | null; marked: number }>(`(() => {
    const w = workbench, list = document.querySelector('.irview .vl');
    const row = list?.querySelector('[aria-selected=true]');
    const line = w.S.sel && w.snapshotAt('twice', w.stepIndex('twice')).snap.lines[w.S.sel.line].text;
    return {
      stage: w.steps('twice')[w.stepIndex('twice')].stage, op: line?.trim().split(' ')[2] ?? '', sel: w.S.sel?.ref ?? null,
      y: row ? Math.round(row.getBoundingClientRect().y - list.getBoundingClientRect().y) : -1,
      view: w.dock.focused(), listed: document.activeElement === list,
      what: document.querySelector('.ir-what')?.textContent ?? '', why: document.querySelector('.ir-why')?.textContent ?? '',
      marked: document.querySelectorAll('.irview .vl-row.sel').length,
    };
  })()`);
  await page.eval(`(() => {
    const w = workbench;
    w.S.fn = 'twice'; w.S.follow = null; w.S.diff = false; w.emit('fn');
    w.open('ir');
    w.goTo('twice', w.steps('twice').findIndex(s => s.ir?.ir === 'mid'));
    document.querySelector('.irview .vl').scrollTop = 0;
    w.dock.focus('ir');
  })()`);
  let s = await state();
  for (let i = 0; i < 20 && s.op !== 'f64.add'; i++) {
    await keys(page, 'ArrowDown');
    s = await state();
  }
  check(s.op === 'f64.add' && s.listed && s.marked === 1, `${label}: the arrow keys reach the addition`);
  await keys(page, 'c', ']', ']');
  s = await state();
  check(s.op === 'f64.add' && s.stage === 'simplify' && s.what.includes('unchanged') && s.listed, `${label}: two steps on, it is unchanged and the list has the keyboard`);
  check(s.y >= 0, `${label}: the followed row is in view`);
  await keys(page, '}');
  s = await state();
  check(s.stage === 'rv32-f64' && s.op === 'helper' && s.what.includes('f64.add') && s.what.includes('__adddf3') && s.why.includes('made from'), `${label}: the next change of the value is its helper call: ${s.why}`);
  await keys(page, 'Enter');
  check((await state()).view === 'lineage', `${label}: Enter opens Lineage`);
  await keys(page, 'Escape');
  s = await state();
  check(s.listed && s.stage === 'rv32-f64' && s.op === 'helper', `${label}: Escape returns to the same row and step`);
  await keys(page, '{');
  s = await state();
  check(s.op === 'f64.add', `${label}: and back to the addition`);
  await keys(page, 'u');
  check(await page.eval("!!document.querySelector('.irview .fold') && !!document.querySelector('.irview .vl-row.sel')"), `${label}: only changes folds the rest and keeps the followed row`);
  await keys(page, 'u');
  // a pin of the same compile, seen from both directions
  await keys(page, 'p', ']');
  const pinned = () => page.eval<string[]>("[...document.querySelectorAll('.ir-side')].map(e => e.textContent)");
  const forward = await pinned();
  await keys(page, '[', '[');
  const back = await pinned();
  check(forward[0]?.endsWith('pinned') && back[1]?.endsWith('pinned'), `${label}: the earlier side is on the left, wherever the pin is: ${forward.join(' → ')}; ${back.join(' → ')}`);
  await keys(page, 'p', 'c');
  // a value that goes away says what removed it, and comes back with its step
  await page.eval(`(() => { const w = workbench; w.goTo('twice', w.steps('twice').findIndex(s => s.ir?.ir === 'mid' && s.stage === 'inline')); w.select('%6'); w.dock.focus('ir'); })()`);
  await keys(page, ']');
  s = await state();
  check(s.sel === null && /simplify: (replaced by|erased)/.test(s.why) && s.what.startsWith('−'), `${label}: a removed value keeps its reason: ${s.why}`);
  await keys(page, '[');
  check((await state()).sel === '%6', `${label}: and is selected again a step earlier`);
}

/** the addition of twice in its assembly and back, with the keyboard alone */
async function readCode(label: string, page: Page): Promise<void> {
  const state = () => page.eval<{ line: string; strip: string; mine: string[]; ref: string | null; view: string | null }>(`(() => {
    const row = document.querySelector('.outputview [aria-selected=true] .vl-t');
    return {
      line: row?.textContent ?? '', strip: document.querySelector('.outputview .ir-inspect').textContent.replace(/\\s+/g, ' '),
      mine: [...document.querySelectorAll('.outputview .mine .ir-mnemonic')].map(e => e.textContent), ref: workbench.S.sel?.ref ?? null, view: workbench.dock.focused(),
    };
  })()`);
  await page.eval(`(() => {
    const w = workbench, c = w.changes('twice').find(c => c.snap.ir === 'mid');
    w.goTo('twice', c.step);
    w.follow('twice', c.snap, c.snap.lines.findIndex(l => l.text.includes('f64.add')));
    w.dock.focus('ir');
  })()`);
  await keys(page, 'o');
  let s = await state();
  check(s.view === 'output' && s.line.includes('call') && s.line.includes('__adddf3') && s.mine.includes('call'), `${label}: the followed addition is marked in the assembly: ${s.strip}`);
  await keys(page, 'Home', 'ArrowDown');
  s = await state();
  check(s.strip.includes('prologue') && s.strip.includes('writes'), `${label}: the frame's code belongs to no value: ${s.strip}`);
  await keys(page, 'n');
  check((await state()).mine.includes('call'), `${label}: n returns to the value's code`);
  await keys(page, 'End', 'i');
  s = await state();
  check(s.view === 'ir', `${label}: i opens the IR`);
  const bytecode = await page.eval<string>(`(async () => {
    const w = workbench, c = w.changes('twice').find(c => c.snap.ir === 'mid');
    w.goTo('twice', c.step);
    w.follow('twice', c.snap, c.snap.lines.findIndex(l => l.text.includes('f64.add')));
    w.setTarget('bytecode');
    await w.output('bytecode');
    w.open('output');
    return document.querySelector('.outputview [aria-selected=true] .vl-t')?.textContent ?? '';
  })()`);
  check(/Add/.test(bytecode), `${label}: and in the bytecode it came from: ${bytecode}`);
  await page.eval("(async () => { workbench.setTarget('rv32'); await workbench.output('rv32'); workbench.open('output'); })()");
}

async function inspectNative(label: string, page: Page): Promise<void> {
  const inspect = async (profile: boolean, variant = false) => {
    await page.eval(`(() => {
      const w = workbench;
      window.lastSummary = w.S.summary;
      w.open('settings');
      if (${variant}) {
        document.querySelector('[name=maxCallee]').value = '0';
        document.querySelector('[name=eliminateLoads]').checked = false;
      }
      document.querySelector('[name=train]').checked = ${profile};
      document.querySelector('[name=optimize]').checked = ${profile};
      document.querySelector('[data-inspect]').click();
    })()`);
    await page.waitFor("workbench.S.summary !== lastSummary && !workbench.S.busy && (workbench.S.outputs.has('rv32') || document.querySelector('.bad'))", 300000);
    const problem = await page.eval("workbench.S.outputs.has('rv32') ? null : document.querySelector('.bad')?.textContent");
    if (problem) throw Error('RV32 inspection failed: ' + problem);
  };
  check(await page.eval(`(async () => {
    const w = workbench;
    const pending = w.output('rv32');
    await Promise.resolve();
    if (document.querySelector('#cancelBtn').hidden) return false;
    await w.cancel();
    return await pending === null && !w.S.summary && !w.S.outputs.size;
  })()`), `${label}: Cancel stops a native request and drops its graph`);
  await inspect(true);
  check(await page.eval(`(async () => {
    const w = workbench, s = w.S, output = s.outputs.get('rv32');
    const steps = w.steps('twice');
    const irs = new Set(steps.map(entry => entry.ir?.ir));
    const i = steps.findIndex(entry => entry.ir?.ir === 'tjs');
    w.open('passes');
    document.querySelector('[data-step="' + i + '"]').click();
    const line = steps[i].ir.lines.find(l => l.loc && l.lineage?.rows.some(r => r.ir === 'ign'));
    w.open('lineage');
    w.select(line.ref);
    const ops = [...document.querySelectorAll('.ir-mnemonic')];
    const aligned = ops.length > 1 && ops.every(o => o.getBoundingClientRect().x === ops[0].getBoundingClientRect().x);
    const trail = document.querySelector('.ir-trail')?.textContent.includes('ign');
    const source = s.lineage.rows.some(r => r.ir === 'source' && r.how.startsWith('main.js:2:'));
    w.open('cfg');
    const graph = !!document.querySelector('svg.cfg .node');
    w.open('ir');
    w.open('output');
    return aligned && trail && source && graph && ['ign', 'tjs', 'mid', 'rv32'].every(ir => irs.has(ir)) &&
      output.trace.stages.some(st => st.name === 'record profile') && output.index.twice >= 0 &&
      document.querySelector('[data-jump]').value === 'twice' && steps.some(st => st.group === 'mid' && st.stage !== 'lower');
  })()`), `${label}: profiled RV32, aligned IR, opcode trail, Mid passes, CFG, historical lineage and assembly jump`);
  await followValue(label, page);
  await readCode(label, page);
  check(await page.eval(`(() => {
    const output = workbench.S.outputs.get('rv32');
    const symbol = output.symbols[output.index.twice];
    const height = () => document.querySelector('[data-jump]').closest('.tabbody').querySelector('.vl-inner').offsetHeight;
    const small = height();
    const named = document.querySelector('.asm-comment').textContent.includes(symbol.name);
    document.querySelector('[data-comments]').click();
    const clean = !document.querySelector('.asm-comment');
    document.querySelector('[data-comments]').click();
    document.querySelector('[data-scope=module]').click();
    const all = height();
    const jump = document.querySelector('[data-jump]');
    jump.value = 'main#call';
    jump.dispatchEvent(new Event('change'));
    document.querySelector('[data-scope=function]').click();
    return named && clean && all > small && document.querySelector('.asm-comment').textContent.includes('main#call');
  })()`), `${label}: RV32 function scope, symbol jump, full listing and comment toggle`);
  await run(page);
  await page.waitFor("document.querySelector('.runview .term-out')?.textContent.includes('[exit 0]')", 60000);
  check((await termText(page)).includes('42'), `${label}: Run uses Ign with RV32 on screen`);
  for (const target of ['x64', 'a64']) {
    check(await page.eval(`(async () => {
      const picker = document.querySelector('#targetSel');
      picker.value = '${target}';
      picker.dispatchEvent(new Event('change'));
      const o = await workbench.output('${target}');
      return workbench.S.follow && o.index.twice >= 0 && workbench.steps('twice').some(s => s.ir?.ir === '${target}');
    })()`), `${label}: switch to ${target} with independent IR and assembly`);
  }
  await page.eval("workbench.setTarget('rv32')");
  await inspect(true, true);
  check(await page.eval(`(() => {
    const w = workbench;
    const opts = w.S.project.spec.compile.options;
    return opts.maxCallee === 0 && opts.eliminateLoads === false && !('train' in opts) &&
      w.S.outputs.get('rv32').trace.stages.some(s => s.name === 'reuse profile') &&
      !w.steps('twice').some(s => s.stage === 'tjs.inline') &&
      w.steps('twice').some(s => s.ir?.lines.some(l => l.help?.includes('double-precision')));
  })()`), `${label}: generated controls reuse feedback, preserve cold code and display operation help`);
  await inspect(false);
  check(await page.eval(`!workbench.S.outputs.get('rv32').trace.stages.some(s => s.name === 'record profile') &&
    !workbench.steps('twice').some(s => s.group === 'mid' && s.stage !== 'lower') &&
    !workbench.S.outputs.has('a64')`), `${label}: unprofiled, no Mid optimizer, fresh target cache`);
  await page.eval("workbench.setTarget('bytecode')");
  await page.waitFor("!workbench.S.busy && workbench.S.outputs.has('bytecode')");
  await page.eval("workbench.open('projects')");
}

async function jsSession(label: string, page: Page, url: string): Promise<void> {
  const open = async () => {
    await page.goto(url);
    await page.waitFor('window.workbench && workbench.S.project && workbench.targets.length', 60000);
  };
  const edit = (text: string) => page.eval(`(async () => {
    await workbench.S.project.write('main.js', ${JSON.stringify(text)});
    workbench.S.rev.edit();
    return (await workbench.compile()).ok;
  })()`);
  await open();
  await page.waitFor("document.querySelector('[data-guide] h1')?.textContent === 'Twice'");
  check(await page.eval("document.querySelector('[data-previous]').disabled"), `${label}: guide starts at Twice`);
  await page.eval("document.querySelector('[data-next-example]').click()");
  await page.waitFor("workbench.S.project.id === 'clamp' && document.querySelector('[data-guide] h1')?.textContent === 'Clamp a value'");
  await page.eval("document.querySelector('[data-previous]').click()");
  await page.waitFor("workbench.S.project.id === 'twice' && document.querySelector('[data-guide] h1')?.textContent === 'Twice'");
  await page.eval(`(document.querySelector('#projBtn').click(), document.querySelector('#projMenu [data-project=gcd]').click())`);
  await page.waitFor("workbench.S.fn === 'gcd' && document.querySelector('[data-guide] h1')?.textContent === 'Euclid’s loop'");
  await page.eval("workbench.openProject('twice').then(() => 1)");
  check(await page.eval("workbench.S.target === 'bytecode' && !workbench.views.profile"), `${label}: JS target and views`);
  check(await page.eval(`(async () => {
    const pending = workbench.compile();
    await workbench.cancel();
    return await pending === null && !workbench.S.summary;
  })()`), `${label}: cancel discards the compiler graph`);
  const h = await compile(page, 'twice');
  check(h.ok && h.fns === 2, `${label}: Twice compiles${h.err ? ' ' + h.err : ''}`);
  check(await page.eval(`(async () => {
    const o = await workbench.output('bytecode');
    const line = workbench.S.summary.trace.functions.twice[0].ir.lines.find(l => l.ref && l.loc);
    workbench.select(line.ref);
    return o.text.includes('Add') && Object.values(o.notes).some(n => n.help.startsWith('Add(') && n.loc?.startsWith('main.js:2:')) &&
      line.loc.startsWith('main.js:2:') && workbench.S.lineage?.ref === line.ref;
  })()`), `${label}: source locations, bytecode signatures and Ign lineage`);
  await run(page);
  await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('[exit 0]')`, 60000);
  check((await termText(page)).includes('42'), `${label}: Twice returns 42`);
  await inspectNative(label, page);
  await page.eval(`(workbench.open('ir'), document.querySelector('[data-pin]').click(), 1)`);
  await edit('function twice(x) { return x - x } return twice(21)');
  check(await page.eval(`(document.querySelector('[data-mode=diff]').click(), workbench.S.sel === null && document.querySelector('.ir-note').textContent.includes('matched by text') && !!document.querySelector('.ir-pin') && !!document.querySelector('.ir-tally .m-added'))`), `${label}: the pin survives an edit, is compared by text and says so, and the old value is dropped`);
  await page.eval(`(() => {
    workbench.open('settings');
    const mode = document.querySelector('[name=mode]');
    mode.value = 'script';
    mode.dispatchEvent(new Event('change'));
    document.querySelector('[data-saverun]').click();
  })()`);
  await page.waitFor("workbench.S.project.spec.compile.options.mode === 'script' && !workbench.S.summary?.ok", 60000);
  check(await page.eval("!!workbench.S.summary.diagnostics[0].line"), `${label}: script setting disallows a top-level return`);
  await page.eval(`(() => {
    document.querySelector('[name=mode]').value = 'body';
    document.querySelector('[data-saverun]').click();
  })()`);
  await page.waitFor("workbench.S.project.spec.compile.options.mode === 'body' && workbench.S.summary?.ok", 60000);
  await edit('return (');
  check(await page.eval('!workbench.S.summary.ok && workbench.S.summary.diagnostics[0].line === 1'), `${label}: syntax error location`);
  await edit('for (;;) {}');
  await run(page);
  await page.waitFor('!!workbench.S.running', 60000);
  await page.eval("document.querySelector('.runview [data-stop]').click()");
  await page.waitFor("!workbench.S.running", 60000);
  check(await page.eval("!!workbench.S.summary.trace.functions.main && !!workbench.S.outputs.get('bytecode')"), `${label}: Stop keeps inspection available`);
  await edit('return 17');
  await page.goto('about:blank'); // navigating to an unchanged hash alone can skip the reload
  await open();
  check(await page.eval("workbench.S.project.read('main.js') === 'return 17'"), `${label}: edits survive reload`);
  await inspectCapture(label, page);
  await page.eval("workbench.cfg.projects.reset('twice')");
  const m = await compile(page, 'modules');
  check(m.ok && await page.eval("workbench.targets.length === 1 && workbench.S.target === 'bytecode'"), `${label}: Modules compile${m.err ? ' ' + m.err : ''}`);
  await run(page);
  await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('[exit 0]')`, 60000);
  const text = await termText(page);
  check(text.includes('total') && text.includes('42'), `${label}: linked module exports total 42`);
  const ledger = await compile(page, 'ledger');
  check(ledger.ok && await page.eval(`(() => {
    workbench.open('about');
    const last = document.querySelector('[data-next-example]').disabled &&
      document.querySelector('[data-guide] h1').textContent === 'A modular ledger';
    document.querySelector('[data-guide] [data-link="view:settings"]').click();
    const entries = [...document.querySelectorAll('[name=entry] option')].map(o => o.value);
    return last && entries.length === 3 && entries.every(e => e.endsWith('.js'));
  })()`), `${label}: last guide opens Settings with just the three sources`);
  await run(page);
  await page.waitFor("document.querySelector('.runview .term-out')?.textContent.includes('[exit 0]')", 60000);
  check((await termText(page)).includes('accepted'), `${label}: ledger exports the transaction count`);
}

async function session(label: string, url: (file: string) => string): Promise<void> {
  const b = await Browser.launch();
  try {
    const page = await b.newPage();
    const t0 = performance.now();
    if (js) await jsSession(label, page, url('workbench-js.html') + '#twice');
    else await cSession(label, page, url, t0);
    const bad = page.console.filter(c => c.type === 'exception' || c.type === 'error' || c.type === 'log-error');
    check(!bad.length, `${label}: no exceptions or errors in the console${bad.length ? `: ${bad.map(c => c.text.slice(0, 200)).join(' | ')}` : ''}`);
    const mem = b.peakMemory().filter(m => m.type === 'renderer').map(m => Math.round(m.kib / 1024));
    console.log(`${label}: renderer peak RSS ${mem.join(', ')} MiB, ${Math.round((performance.now() - t0) / 1000)} s in all`);
  } finally {
    await b.close();
  }
}

async function cSession(label: string, page: Page, url: (file: string) => string, t0: number) {
  await page.goto(url('workbench.html') + '#hello');
  await page.waitFor('window.workbench && workbench.S.project && workbench.targets.length', 60000);
  console.log(`${label}: page up in ${Math.round(performance.now() - t0)} ms`);
  // the header's menus: the target menu is filled, and the project menu opens on top (not clipped by the header)
  const sel = await page.eval<{ n: number; disabled: boolean }>(`(() => { const s = document.getElementById('targetSel'); return { n: s.options.length, disabled: s.disabled }; })()`);
  check(sel.n >= 2 && !sel.disabled, `${label}: the target menu has ${sel.n} targets before any compile`);
  const menu = await page.eval<{ shown: boolean; onTop: boolean; items: number }>(
    `(() => { document.getElementById('projBtn').click(); const m = document.getElementById('projMenu'); const r = m.getBoundingClientRect(); const at = document.elementFromPoint(r.x + 30, r.y + Math.min(60, r.height / 2)); const o = { shown: !m.hidden && r.height > 50, onTop: !!at && m.contains(at), items: m.querySelectorAll('[data-project]').length }; document.getElementById('projBtn').click(); return o; })()`,
  );
  check(menu.shown && menu.onTop && menu.items >= 6, `${label}: the project menu opens on top of the page (${menu.items} projects)`);
  const h = await compile(page, 'hello');
  check(h.ok && h.fns > 10, `${label}: hello compiles (${Math.round(h.ms)} ms, ${h.fns} functions)${h.err ? ` ${h.err}` : ''}`);
  await run(page);
  await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('[exit 0]')`, 60000);
  const out = await termText(page);
  check(out.includes('hello from ctk-c, 2 arguments') && out.includes('  two'), `${label}: hello runs: ${JSON.stringify(out.split('\n').slice(1, 3))}`);
  // PR #21 review: an edit takes effect at once (Run right after typing uses it), and one made while a compile runs
  // is not lost when the compile ends (the result stays stale, so Run compiles again)
  const typeInto = (from: string, to: string) =>
    `(() => { const ta = document.querySelector('.ed textarea, textarea.bigedit'); ta.value = ta.value.replace(${JSON.stringify(from)}, ${JSON.stringify(to)}); ta.dispatchEvent(new Event('input')); return 1; })()`;
  await page.eval(`(workbench.S.edit = 'hello.c', workbench.open('editor'), workbench.emit('editor'), 1)`);
  await page.waitFor(`document.querySelector('.ed textarea, textarea.bigedit')`, 10000);
  await page.eval(typeInto('hello from ctk-c', 'edited at once'));
  await run(page);
  await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('[exit 0]')`, 60000).catch(() => null);
  const e1 = await termText(page);
  check(e1.includes('edited at once'), `${label}: Run right after typing uses the edit: ${JSON.stringify(e1.split('\n').slice(1, 2))}`);
  await page.eval(`(workbench.open('editor'), workbench.emit('editor'), 1)`);
  await page.waitFor(`document.querySelector('.ed textarea, textarea.bigedit')`, 10000);
  const staleAfter = await page.eval<boolean>(
    `(() => { const c = workbench.compile(); ${typeInto('edited at once', 'edited during compile')}; return c.then(() => workbench.S.rev.stale); })()`,
    120000,
  );
  check(staleAfter, `${label}: an edit made during a compile leaves the result stale`);
  await run(page);
  await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('edited during compile')`, 60000).catch(() => null);
  const e2 = await termText(page);
  check(e2.includes('edited during compile'), `${label}: Run then compiles the edit: ${JSON.stringify(e2.split('\n').slice(1, 2))}`);
  const steps = await page.eval<number>(`Object.values(workbench.S.summary.trace.functions).reduce((n, s) => n + s.length, 0)`);
  check(steps > 10, `${label}: the trace has ${steps} steps`);
  const x64 = await page.eval<{ lines: number }>(`workbench.output('x64').then(o => ({ lines: o.text.split('\\n').length }))`, 120000);
  check(x64.lines > 100, `${label}: x86-64 output, ${x64.lines} lines`);
  const c = await page.eval<{ steps: number; text: number; longest: number; keeps: boolean }>(`(() => {
    const w = workbench, S = w.S;
    S.fn = 'main'; w.setTarget('x64'); w.emit('fn'); w.open('ir');
    S.diff = true; w.emit('diff');
    const steps = w.changes('main');
    let text = 0;
    for (const { step } of steps) { w.goTo('main', step); if (document.querySelector('.ir-note').textContent.includes('matched by text')) text++; }
    const mid = steps.find(s => s.snap.ir === 'mid');
    const calls = mid.snap.lines.flatMap((l, i) => / call /.test(l.text) ? [i] : []);
    let longest = 0;
    for (const i of calls) { w.follow('main', mid.snap, i); longest = Math.max(longest, w.path().filter(p => p.line !== undefined).length); }
    const keeps = !!document.querySelector('.ir-chip');
    S.diff = false; S.follow = null; w.emit('step', 'diff');
    return { steps: steps.length, text, longest, keeps };
  })()`, 120000);
  check(c.steps > 3 && c.text === 0 && c.longest === c.steps && c.keeps, `${label}: C values keep their identity to x86-64: ${JSON.stringify(c)}`);
  await page.waitFor("workbench.S.project.record.files['hello.c']?.includes('edited during compile')", 60000);
  await page.eval("workbench.setTarget('x64')");
  await run(page);
  await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('[exit 0]')`, 60000);
  check((await termText(page)).includes('edited during compile'), `${label}: C still runs with x86-64 selected`);
  check(await page.eval(`(async () => {
    const restored = await workbench.cfg.projects.open('hello');
    const edited = restored.read('hello.c').includes('edited during compile');
    await workbench.cfg.projects.reset('hello');
    const original = await workbench.cfg.projects.open('hello');
    workbench.setTarget('wasm');
    return edited && original.read('hello.c').includes('hello from ctk-c');
  })()`), `${label}: C project edits persist and reset`);
  // runtime profiling (CTK-028): the loops example compiled with block counts; its profile reaches the Profile view
  await page.eval(`workbench.openProject('loops', { quiet: true, layout: false }).then(() => (workbench.S.project.spec.compile.profile = 'blocks', 1))`);
  const lp = await page.eval<{ ok: boolean }>(`workbench.compile().then(s => ({ ok: s.ok }))`, 120000);
  await page.eval(`(workbench.S.profile = null, 1)`);
  await run(page);
  await page.waitFor('workbench.S.profile', 60000).catch(() => null);
  const prof = await page.eval<{ fns: number; lines: number; top: string } | null>(`workbench.S.profile && { fns: workbench.S.profile.data.functions.length, lines: workbench.S.profile.data.lines.length, top: workbench.S.profile.data.lines[0] ? workbench.S.profile.data.lines[0].file + ':' + workbench.S.profile.data.lines[0].line : '' }`);
  await page.eval(`(workbench.open('profile'), workbench.emit('profile'), 1)`);
  const rows = await page.eval<number>(`new Promise(ok => setTimeout(() => ok(document.querySelectorAll('.dock [data-pfn]').length), 200))`);
  check(lp.ok && !!prof && prof.fns > 0 && prof.lines > 0 && /loops\.c:/.test(prof.top) && rows > 0, `${label}: a profiled run's profile: ${JSON.stringify(prof)}, ${rows} rows in the Profile view`);
  await page.eval(`(workbench.S.project.spec.compile.profile = '', 1)`);
  const fr = await compile(page, 'freestanding');
  await run(page);
  await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('[exit 0]')`, 30000);
  const fo = await termText(page);
  check(fr.ok && fo.includes('add(2, 3) = 5') && fo.includes('popcount(255) = 8'), `${label}: freestanding exports: ${JSON.stringify(fo.split('\n').slice(1, 5))}`);
  if (!skip.has('sqlite')) {
    const s = await compile(page, 'sqlite');
    check(s.ok, `${label}: SQLite compiles (${Math.round(s.ms)} ms, ${s.fns} functions)${s.err ? ` ${s.err}` : ''}`);
    await run(page);
    await page.waitFor(`document.querySelector('.runview .term-in input')`, 120000);
    await page.eval(`(() => { const i = document.querySelector('.runview .term-in input'); i.value = "CREATE TABLE t(a, b); INSERT INTO t VALUES (1, 'x'), (2, 'y'), (39, 'z'); SELECT sum(a), group_concat(b, '') FROM t;"; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); return 1; })()`);
    await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('42|xyz')`, 60000).catch(() => null);
    const so = await termText(page);
    check(so.includes('42|xyz'), `${label}: SQLite answers a query: ${JSON.stringify(so.split('\n').filter(Boolean).slice(-2))}`);
    // PR #24 review: "Run again" on a profiled, still-running session; the old session's end must not disable the new
    // one's Stop button or write [stopped] into its terminal
    await page.eval(`(workbench.S.project.spec.compile.profile = 'calls', workbench.S.rev.edit(), 1)`);
    await run(page);
    await page.waitFor(`document.querySelector('.runview .term-in input')`, 120000);
    await page.eval(`(document.querySelector('.runview [data-run]').click(), 1)`);
    await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('running sqlite') && document.querySelector('.runview .term-in input')`, 120000).catch(() => null);
    await new Promise(r => setTimeout(r, 600)); // past the old session's 300 ms wait for its counters
    const again = await page.eval<{ stop: boolean; text: string }>(`({ stop: !document.querySelector('.runview [data-stop]').disabled, text: document.querySelector('.runview .term-out').textContent })`);
    check(again.stop && !again.text.includes('[stopped]'), `${label}: Run again on a profiled session: Stop ${again.stop ? 'enabled' : 'DISABLED'}${again.text.includes('[stopped]') ? ', [stopped] in the new terminal' : ''}`);
    await page.eval(`(document.querySelector('.runview [data-stop]').click(), workbench.S.project.spec.compile.profile = '', workbench.S.rev.edit(), 1)`);
  }
  if (!skip.has('doom')) {
    // from file://, the WAD comes inside workbench-full.html; served, from beside the page
    if (label === 'file') {
      await page.goto(url('workbench-full.html') + '#doom');
      await page.waitFor('window.workbench && workbench.S.project && workbench.targets.length', 60000);
    }
    const d = await compile(page, 'doom');
    check(d.ok, `${label}: Doom compiles (${Math.round(d.ms)} ms, ${d.fns} functions)${d.err ? ` ${d.err}` : ''}`);
    await run(page);
    await page.waitFor('window.doom && window.doom.frames >= 20', 120000).catch(() => null);
    const st = await page.eval<{ frames: number; hash: number; exited: number | null }>('window.doom ? { frames: doom.frames, hash: doom.hash, exited: doom.exited } : null');
    check(!!st && st.frames >= 20 && st.exited === null, `${label}: Doom runs: ${JSON.stringify(st)}`);
  }
}

const required = js ? 'workbench-js.html' : 'workbench.html';
if (!existsSync(join(DIST, required))) throw new Error(`${required} is missing. Build with ${js ? '--js' : '--full'}.`);
if (js) skip.add('core');
if (only !== 'file') {
  const { server, url } = await serve(0);
  try {
    await session('served', f => `${url}/${f}`);
  } finally {
    server.close();
  }
}
if (only !== 'served') {
  if (!js && !skip.has('doom') && !existsSync(join(DIST, 'workbench-full.html'))) throw new Error('workbench-full.html is missing: build with --full');
  await session('file', f => `file://${join(DIST, f)}`);
}
// workbench-core.html (build with --core): the examples only; it opens, compiles and runs hello from file://
if (!skip.has('core') && existsSync(join(DIST, 'workbench-core.html'))) {
  const b = await Browser.launch();
  try {
    const page = await b.newPage();
    await page.goto(`file://${join(DIST, 'workbench-core.html')}#hello`);
    await page.waitFor('window.workbench && workbench.S.project && workbench.targets.length', 60000);
    const ids = await page.eval<string[]>('workbench.S.info.map(p => p.id)');
    check(!ids.includes('sqlite') && !ids.includes('doom') && ids.includes('hello'), `core: the examples only: ${ids.join(' ')}`);
    const h = await compile(page, 'hello');
    await run(page);
    await page.waitFor(`document.querySelector('.runview .term-out')?.textContent.includes('[exit 0]')`, 60000).catch(() => null);
    const out = await termText(page);
    check(h.ok && out.includes('hello from ctk-c'), `core: hello compiles and runs: ${JSON.stringify(out.split('\n').slice(1, 2))}`);
    const bad = page.console.filter(c => c.type === 'exception' || c.type === 'error' || c.type === 'log-error');
    check(!bad.length, `core: no exceptions or errors in the console${bad.length ? `: ${bad.map(c => c.text.slice(0, 200)).join(' | ')}` : ''}`);
  } finally {
    await b.close();
  }
} else if (!skip.has('core')) console.log('core: workbench-core.html not built (--core): skipped');
console.log(failures ? `smoke: ${failures} failed` : 'smoke: all passed');
process.exit(failures ? 1 : 0);
