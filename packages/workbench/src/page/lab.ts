// A pass list edits project options. Selecting an occurrence only moves the existing IR comparison.
import type { Help } from '@go-go-golems/compiler-toolkit';
import type { FnStep } from '../adapter.ts';
import type { PassOccurrence } from '../experiment.ts';
import type { Workbench } from './app.ts';
import { controlField, controlValues } from './controls.ts';
import { C, R, T } from './dock.ts';
import type { Layout, View } from './dock.ts';
import { allocationView, decisionView } from './evidence.ts';
import { esc, guarded, ms, toast } from './ui.ts';
import { needProject } from './view-utils.ts';

export const labLayout: Layout = {
  title: 'Lab',
  about: 'Edit a pass, compare IR and follow decisions into native instructions',
  make: () => R([
    T(['experiment', 'graph', 'settings', 'projects', 'files'], 22),
    C([T(['ir', 'cfg', 'passes'], 60), T(['output', 'run', 'console'], 40)], 54),
    C([T(['decisions', 'allocations', 'lineage'], 55), T(['source', 'editor', 'about'], 45)], 24),
  ]),
};

/** An omitted pass leaves the preceding boundary intact. Missing function observations never imply execution. */
export function passBoundary(steps: FnStep[], passes: PassOccurrence[], pass: PassOccurrence) {
  const last = (id: string) => steps.map(s => s.occurrence).lastIndexOf(id);
  const first = (id: string) => steps.findIndex(s => s.occurrence === id);
  if (pass.status !== 'disabled') {
    const step = last(pass.id);
    return step < 0 ? null : { step, before: first(pass.id) - 1 };
  }
  const i = passes.indexOf(pass);
  const previous = passes.slice(0, i).reverse().find(p => p.status !== 'disabled');
  const next = passes.slice(i + 1).find(p => p.status !== 'disabled');
  const step = previous ? last(previous.id) : next ? first(next.id) - 1 : -1;
  return step < 0 ? null : { step, before: step };
}

function passName(passes: PassOccurrence[], index: number): string {
  const name = passes[index].name;
  const same = passes.filter(p => p.name === name);
  return same.length === 1 ? name : `${name} · ${same.indexOf(passes[index]) + 1}`;
}

function documentation(help: Help): string {
  return [help.summary, help.detail].filter(Boolean).map(s => `<p>${esc(s)}</p>`).join('') +
    (help.examples ?? []).map(s => `<pre>${esc(s)}</pre>`).join('') +
    (help.links ?? []).filter(l => /^https?:\/\//.test(l.href))
      .map(l => `<a target="_blank" rel="noopener noreferrer" href="${esc(l.href)}">${esc(l.label)}</a>`).join(' ');
}

function graphView(wb: Workbench): View {
  const S = wb.S;
  const expanded = new Set<string>();
  return {
    title: 'Graph',
    on: ['compile', 'output', 'project', 'settings', 'files', 'select'],
    render(el) {
      const graph = S.summary?.graph;
      const target = wb.targets.find(t => t.id === S.target);
      if (!graph) {
        el.innerHTML = '<p class="lab-pad">Compile a project with a declared stage graph to inspect it here.</p>';
        return;
      }
      const top = el.querySelector('.scroll')?.scrollTop ?? 0;
      const rows = graph.stages.map((s, i) => {
        const state = s.runs ? `${s.runs}×` : 'unrun';
        const inputs = s.dependencies.length ? '← ' + s.dependencies.join(', ') : 'input';
        return `<details class="graph-node" data-stage="${i}" ${expanded.has(s.name) ? 'open' : ''}>
          <summary><strong>${esc(s.name)}</strong> <small>${s.assigned ? 'assigned · ' : ''}${state}</small>
          <span>${esc(inputs)}</span>${s.label ? `<b>${esc(s.label)}</b>` : ''}</summary>
          ${documentation(s.help) || '<p>No additional help for this stage.</p>'}</details>`;
      });
      el.innerHTML = `<div class="tabbody col"><div class="scroll lab-pad">
        <h3>${esc(graph.name)}</h3>${documentation(graph.help)}
        ${S.rev.stale ? '<p>Inputs changed. These counts belong to the last compile.</p>' : ''}
        <p>${esc(target?.about ?? '')}</p>
        <p class="note">Arrows list declared inputs. Counts are cumulative computations in this session. Expanding a stage only reads help.</p>
        ${rows.join('')}</div></div>`;
      el.querySelector('.scroll')!.scrollTop = top;
      for (const node of el.querySelectorAll<HTMLDetailsElement>('details[data-stage]')) {
        const name = graph.stages[Number(node.dataset.stage)].name;
        node.ontoggle = () => { if (node.open) expanded.add(name); else expanded.delete(name); };
      }
    },
  };
}

export function labViews(wb: Workbench): Record<string, View> {
  const S = wb.S;
  let slot: string | undefined;
  let project = S.project;
  const result = () => S.outputs.get(S.target)?.experiment;
  const selected = (): PassOccurrence | undefined => {
    if (project !== S.project) {
      project = S.project;
      slot = undefined;
    }
    const passes = result()?.passes ?? [];
    const traceSlot = wb.steps(S.fn)[wb.stepIndex(S.fn)]?.occurrence;
    const chosen = passes.find(p => p.id === slot);
    if (chosen && !passBoundary(wb.steps(S.fn), passes, chosen)) return chosen;
    const current = S.boundary?.fn === S.fn ? slot : traceSlot ?? slot;
    return passes.find(p => p.id === current) ?? passes[0];
  };

  const show = (p: PassOccurrence) => {
    const passes = result()!.passes;
    slot = p.id;
    const fn = S.fn;
    const pair = passBoundary(wb.steps(fn), passes, p);
    if (!fn || !pair) {
      S.boundary = null;
      wb.emit('experiment');
      return;
    }
    const params = p.controls?.map(c => `${c.name} ${c.value}`).join(', ');
    const name = passName(passes, passes.indexOf(p)) + (params ? ' · ' + params : '');
    S.diff = true;
    wb.open('ir');
    wb.goTo(fn, pair.step, { fn, occurrence: p.id, ...pair, label: p.status === 'disabled' ? `${name} disabled` : `After ${name}` });
    wb.emit('experiment');
  };

  const experiment: View = {
    title: 'Experiment',
    on: ['compile', 'project', 'output', 'settings', 'fn', 'step', 'diff', 'files', 'experiment'],
    count: () => result()?.passes.length || '',
    render(el) {
      if (!needProject(wb, el)) return;
      const current = S.project!;
      const run = result();
      const p = selected();
      const passes = run?.passes ?? [];
      const fields = [...(run?.controls ?? []), ...(p?.controls ?? [])];
      const target = S.target;
      const trained = !!(run?.trained || S.compiled?.options.train);
      const stale = S.rev.stale;
      const readOnly = S.captured || stale;
      const selectedFn = S.fn;
      const steps = wb.steps(selectedFn);
      const boundary = p && passBoundary(steps, passes, p);
      const name = p && passName(passes, passes.indexOf(p));
      const pinned = S.baseline;
      const train = !!wb.cfg.training && !trained && wb.targets.find(t => t.id === target)?.inspect;
      const execute = async (train: boolean) => {
        const sum = await wb.compile(train ? { train } : undefined);
        if (!sum?.ok || S.project !== current || S.target !== target || S.rev.stale) return;
        const out = await wb.output(target);
        if (!out || S.outputs.get(S.target) !== out) return;
        const pass = out.experiment?.passes.find(item => item.id === slot) ?? selected();
        if (pass) show(pass);
      };
      const timing = [run?.copyMs !== undefined && 'Copy ' + ms(run.copyMs), run?.suffixMs !== undefined && 'Suffix ' + ms(run.suffixMs)].filter(Boolean).join(' · ');
      const top = el.querySelector('.scroll')?.scrollTop;
      const count = (status: PassOccurrence['status']) => passes.filter(pass => pass.status === status).length;
      const status = (pass: PassOccurrence) => pass.status === 'executed' && pass.ms !== undefined ? ms(pass.ms) : pass.status;
      const rows = passes.map((pass, i) => `<button type="button" class="lab-row" data-occurrence="${esc(pass.id)}" aria-current="${p === pass ? 'step' : 'false'}" title="${esc(pass.help?.summary ?? pass.name)}">
        <span class="lab-num">${i + 1}</span><b>${esc(passName(passes, i))}</b><small>${esc(status(pass))}</small></button>`).join('');
      const noRows = S.captured ? 'This capture has no pass controls.' : !S.summary ? 'Compile to inspect the pipeline.'
        : !S.summary.ok ? 'Compilation failed. Open Console for details.' : !S.outputs.has(target) ? 'Open Output to inspect this target.'
        : train ? 'Record a profile to specialize this program and edit its passes.' : 'This output has no editable pass sequence.';
      el.innerHTML = `<div class="tabbody col lab"><div class="scroll">
        <div class="lab-pad">
          <div class="lab-label">Pipeline <span>${esc(target)}</span></div>
          ${passes.length ? `<div class="lab-totals">${['executed', 'reused', 'disabled'].map(s => `<span><b>${count(s as PassOccurrence['status'])}</b>${s}</span>`).join('')}</div>` : `<p>${esc(noRows)}</p>`}
          ${timing ? `<div class="lab-timing">${esc(timing)}</div>` : ''}
          ${stale ? '<p>Inputs changed. Compile again to edit this run.</p>' : ''}
          ${train && !S.captured ? '<button class="btn primary sm" data-train>Record profile</button><p class="note">Runs trusted input in the compiler worker.</p>' : ''}
        </div>
        ${rows}
        ${p ? `<div class="lab-pad saveform settings">
          <div class="lab-label">${esc(name)} <span>${p.status}</span></div>
          ${p.help?.summary ? `<p>${esc(p.help.summary)}</p>` : ''}
          ${p.help?.detail ? `<p class="note">${esc(p.help.detail)}</p>` : ''}
          ${!boundary ? '<p class="note">No function boundary recorded here.</p>' : ''}
          ${!readOnly && p.editable !== false ? `<button type="button" class="btn sm" data-toggle>${p.status === 'disabled' ? 'Enable' : 'Disable'} ${esc(name)}</button>` : ''}
        </div>` : ''}
        ${!readOnly && fields.length ? `<form class="lab-pad saveform settings" data-options>${fields.map(f => controlField(f, current.spec.compile.options)).join('')}<button class="btn primary sm">Apply changes</button></form>` : ''}
        <div class="lab-pad">
          <div class="lab-label">Comparison</div>
          ${pinned ? `<p>${esc(pinned.fn)} · ${esc(pinned.label)}</p><button class="btn sm" data-unpin>Unpin</button>` : '<p class="note">Pin the displayed step to compare it with the next run.</p>'}
          ${selectedFn && wb.snapshotAt(selectedFn, wb.stepIndex(selectedFn)).snap ? `<button class="btn sm" data-lab-pin>${pinned ? 'Replace pin' : 'Pin step'}</button>` : ''}
        </div>
      </div></div>`;
      if (top) el.querySelector('.scroll')!.scrollTop = top;

      const edit = async (toggle: boolean) => {
        if (readOnly || S.project !== current || S.rev.stale || result() !== run) return;
        if (S.busy || wb.compiling) return toast('Finish or cancel the current compile first.');
        const changes = toggle ? {} : controlValues(el, fields);
        if (!changes) return;
        const disabled = new Set(passes.filter(pass => pass.status === 'disabled').map(pass => pass.id));
        if (toggle && p) {
          if (disabled.has(p.id)) disabled.delete(p.id);
          else disabled.add(p.id);
        }
        const c = current.spec.compile;
        // A different plan has its own occurrence keys.
        if (run?.controls?.some(f => f.kind === 'choice' && changes[f.name] !== undefined && changes[f.name] !== f.value)) disabled.clear();
        const options = { ...c.options, ...changes, disabled: [...disabled] };
        wb.cfg.syncPasses?.(options, disabled);
        slot = p?.id;
        S.rev.edit();
        const revision = S.rev.now;
        await current.update({ compile: { ...c, options } });
        if (S.project !== current || S.rev.now !== revision || S.target !== target || result() !== run) return;
        wb.emit('settings');
        await execute(trained);
      };
      const form = el.querySelector<HTMLFormElement>('[data-options]');
      if (form) form.onsubmit = guarded((e: SubmitEvent) => {
        e.preventDefault();
        return edit(false);
      });
      el.onclick = guarded((event: MouseEvent) => {
        const button = (event.target as Element).closest('button');
        if (!button) return;
        const next = passes.find(pass => pass.id === button.dataset.occurrence);
        if (next) return show(next);
        if (button.hasAttribute('data-train')) {
          if (wb.compiling || S.busy) return toast('Finish or cancel the current compile first.');
          return execute(true);
        }
        if (button.hasAttribute('data-toggle')) return edit(true);
        if (button.hasAttribute('data-unpin')) S.baseline = null;
        else if (button.hasAttribute('data-lab-pin') && selectedFn) {
          const step = wb.stepIndex(selectedFn);
          const { snap, at } = wb.snapshotAt(selectedFn, step);
          if (snap) wb.pin(selectedFn, snap, at, S.boundary?.label ?? steps[step].stage);
        } else return;
        wb.emit('diff');
      });
    },
  };
  return { graph: graphView(wb), experiment, decisions: decisionView(wb, selected, show), allocations: allocationView(wb) };
}
