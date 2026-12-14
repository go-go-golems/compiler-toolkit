// Render only measured facts. A transformation's reason must come from the compiler.
import type { Decision, PassOccurrence, RegisterInterval } from '../experiment.ts';
import type { Workbench } from './app.ts';
import type { View } from './dock.ts';
import { esc } from './ui.ts';
import { empty, parseLoc } from './view-utils.ts';

function sourceLink(loc?: string) {
  const pos = parseLoc(loc ?? '');
  return pos ? `<button class="lab-link" data-origin="${esc(loc)}">${esc(pos.file)}:${pos.line}:${pos.col}</button>` : '';
}

function openSource(wb: Workbench, loc: string) {
  const position = parseLoc(loc);
  if (!position) return;
  wb.S.file = position.file;
  wb.S.loc = position;
  wb.open('source');
  wb.emit('source', 'loc');
}

/** A recorded value may have been removed. Look in the pass's input as well as its output. */
function valueSite(wb: Workbench, fn: string, ids: number[], occurrence?: string) {
  const steps = wb.steps(fn);
  const end = occurrence ? steps.findIndex(step => step.occurrence === occurrence) : steps.length - 1;
  if (end < 0) return;
  for (const i of [end, end - 1]) {
    const { snap, at } = wb.snapshotAt(fn, i);
    if (!snap) continue;
    const line = snap.lines.findIndex(l => l.id !== undefined && ids.includes(l.id));
    if (line >= 0) return { snap, at, line };
  }
}

function evidenceRows(records: Decision[], wb: Workbench) {
  return records.map((d, i) => {
    const values = d.values ?? [];
    const links = values.map(id => {
      const site = valueSite(wb, d.fn, [id], d.occurrence);
      const ref = site?.snap.lines[site.line].ref;
      return ref ? `<button class="lab-link" data-decision="${i}" data-value="${id}">${esc(ref)}</button>` : '';
    });
    return `<article class="lab-pad">
      <div class="lab-label">${esc(d.outcome)} <span>${esc(d.fn)}</span></div>
      <p>${esc(d.reason)}</p>
      ${facts(d.facts)}
      <div class="lab-links">${sourceLink(d.loc)}${links.join('')}</div>
    </article>`;
  }).join('');
}

export function decisionView(wb: Workbench, selected: () => PassOccurrence | undefined, show: (pass: PassOccurrence) => void): View {
  return {
    title: 'Decisions',
    on: ['experiment', 'compile', 'output', 'step', 'fn', 'project'],
    render(el) {
      const p = selected();
      const S = wb.S;
      const data = S.outputs.get(S.target)?.experiment;
      if (!p || !data) return empty(el, 'Choose a pass in Experiment to see recorded decisions.');
      const records = (data.decisions ?? []).filter(d => d.occurrence === p.id);
      const steps = wb.steps(S.fn).filter(s => s.occurrence === p.id);
      const description = p.status === 'disabled' ? 'Disabled. This pass did not run.'
        : !steps.length ? 'No step recorded for this function.'
        : steps.some(s => s.removed) ? 'Function removed.'
        : steps.some(s => s.changed) ? 'Function changed.' : 'No change in this function.';
      const ours = records.filter(d => d.fn === S.fn);
      const others = records.filter(d => d.fn !== S.fn);
      const ordered = [...ours, ...others];
      el.innerHTML = `<div class="tabbody col lab"><div class="scroll">
        <div class="lab-pad"><div class="lab-label">${esc(p.name)} <span>${esc(p.status)}</span></div>
        <p><b>${esc(S.fn ?? '')}</b> · ${description}</p>
        ${!ours.length && p.status !== 'disabled' ? '<p class="note">No reason recorded for this function.</p>' : ''}</div>
        ${evidenceRows(ordered, wb)}
      </div></div>`;
      el.onclick = e => {
        const button = (e.target as Element).closest('button');
        if (!button) return;
        if (button.dataset.origin) return openSource(wb, button.dataset.origin);
        const d = ordered[Number(button.dataset.decision)];
        if (!d) return;
        const site = valueSite(wb, d.fn, [Number(button.dataset.value)], d.occurrence);
        if (site) {
          S.fn = d.fn;
          wb.emit('fn');
          show(p);
          wb.follow(d.fn, site.snap, site.line);
        }
      };
    },
  };
}

function facts(values?: Record<string, number | string | boolean>) {
  if (!values || !Object.keys(values).length) return '';
  return `<dl class="lab-facts">${Object.entries(values).map(([key, value]) => `<dt>${esc(key)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>`;
}

function timeline(intervals: RegisterInterval[], selected: number) {
  if (!intervals.length) return '';
  // Incoming parameters can start before instruction zero. Register allocation uses inclusive endpoints.
  const start = intervals.reduce((min, r) => Math.min(min, r.start), 0);
  const limit = intervals.reduce((max, r) => Math.max(max, r.end + 1), 1) - start;
  const picked = intervals[selected];
  return `<div class="lab-times">${intervals.map((r, i) => {
    const overlap = picked && picked.start <= r.end && r.start <= picked.end;
    const where = `${r.start}–${r.end}${r.crossesCall ? ' · across call' : ''}`;
    return `<button class="lab-interval${overlap ? ' overlap' : ''}" aria-pressed="${i === selected}" data-interval="${i}" title="${esc(r.name)} · ${where}">
      <span>${esc(r.name)}</span><b>${esc(r.location)}</b>
      <i><i style="left:${100 * (r.start - start) / limit}%;width:${100 * (r.end + 1 - r.start) / limit}%"></i></i>
      <small>${where}</small></button>`;
  }).join('')}</div>`;
}

export function allocationView(wb: Workbench): View {
  let selection: RegisterInterval | undefined;
  return {
    title: 'Allocations',
    on: ['compile', 'project', 'output', 'fn'],
    render(el) {
      const S = wb.S;
      const profile = S.outputs.get(S.target)?.experiment?.allocations;
      if (!profile) return empty(el, 'This target has no recorded allocation profile.');
      const { training, objects, registers } = profile;
      const regs = registers?.find(r => r.fn === S.fn);
      const intervals = regs?.intervals ?? [];
      const top = el.querySelector('.scroll')?.scrollTop;
      el.innerHTML = `<div class="tabbody col lab"><div class="scroll">
        <div class="lab-pad"><div class="lab-label">Registers <span>${esc(S.target)} · ${esc(S.fn)}</span></div>
        ${regs ? facts(regs.stats) : '<p>No register counts for this function.</p>'}
        ${intervals.length ? '<p class="note">Select a live range to highlight overlaps.</p>' : ''}</div>
        ${timeline(intervals, intervals.findIndex(r => r === selection))}
        ${objects ? `<div class="lab-pad"><div class="lab-label">Object sites <span>Static</span></div>
          ${facts({ candidates: objects.candidates, virtual: objects.virtual })}
          ${Object.keys(objects.real).length ? '<p>Kept real</p>' + facts(objects.real) : ''}</div>` : ''}
        ${training ? `<div class="lab-pad"><div class="lab-label">Training <span>Run ${esc(training.id)}</span></div>
          <p class="note">Observed creation events during training. Native heap traffic is unmeasured.</p>
          ${training.sites.map(s => `<p><b>${esc(s.count)} × ${esc(s.kind)}</b> · ${esc(s.fn ?? 'unattributed')} ${sourceLink(s.loc)}</p>`).join('') || '<p>No creation events.</p>'}</div>` : ''}
      </div></div>`;
      if (top) el.querySelector('.scroll')!.scrollTop = top;
      el.onclick = event => {
        const button = (event.target as Element).closest('button');
        if (!button) return;
        if (button.dataset.origin) return openSource(wb, button.dataset.origin);
        selection = intervals[Number(button.dataset.interval)];
        if (selection?.value !== undefined && S.fn) {
          const site = valueSite(wb, S.fn, [selection.value]);
          if (site) {
            wb.goTo(S.fn, site.at);
            wb.follow(S.fn, site.snap, site.line);
          }
        }
        this.render(el);
      };
    },
  };
}
