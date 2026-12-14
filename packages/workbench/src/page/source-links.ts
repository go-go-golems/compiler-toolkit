import type { IRSnapshot, OutputResult } from '../adapter.ts';
import type { Workbench } from './app.ts';
import { opcodeOf } from './instruction.ts';
import { functionRange } from './listing.ts';
import { esc } from './ui.ts';
import { parseLoc } from './view-utils.ts';

interface Site {
  fn: string;
  snap: IRSnapshot;
  step: number;
  line: number;
  column: number;
  emitted: boolean;
}

// A source position can name many values. Deduplicate unchanged observations of the same value in a function.
// Use the target's last observation first so a surviving value can take the reader straight to the machine code.
const indexes = new WeakMap<OutputResult, Map<string, Site[]>>();
function indexOf(wb: Workbench, out: OutputResult) {
  const cached = indexes.get(out);
  if (cached) return cached;
  const index = new Map<string, Site[]>();
  const functions = new Set([...Object.keys(wb.S.summary!.trace.functions), ...Object.keys(out.trace.functions)]);
  for (const fn of functions) {
    const seen = new Set<string>();
    const emitted = new Set<number>();
    const range = out.code && functionRange(out, fn);
    if (out.code && range) {
      for (let row = range.start; row < range.end; row++) {
        for (const value of out.code[row]?.values ?? []) emitted.add(value);
      }
    }
    for (const { snap, step } of wb.changes(fn).reverse()) {
      snap.lines.forEach((l, line) => {
        const pos = l.loc && parseLoc(l.loc);
        if (!pos || !l.ref) return;
        const key = `${pos.file}:${pos.line}`;
        const id = `${l.loc}:${l.id}`;
        if (l.id !== undefined && seen.has(id)) return;
        seen.add(id);
        if (!index.has(key)) index.set(key, []);
        index.get(key)!.push({ fn, snap, step, line, column: pos.col, emitted: l.id !== undefined && emitted.has(l.id) });
      });
    }
  }
  indexes.set(out, index);
  return index;
}

/** Follow one recorded source match through the normal IR and listing views. */
export function sourceLinks(wb: Workbench, host: HTMLElement, file: string, line: number) {
  const S = wb.S;
  const output = S.outputs.get(S.target);
  if (!wb.cfg.experiment || !S.summary || !output || S.rev.stale) return;
  const sites = [...(indexOf(wb, output).get(`${file}:${line}`) ?? [])];
  if (!sites.length) return;
  sites.sort((a, b) => Number(b.emitted) - Number(a.emitted)
    || Number(b.column === S.loc?.col) - Number(a.column === S.loc?.col)
    || Number(b.fn === S.fn) - Number(a.fn === S.fn));
  const active = sites.findIndex(site => site.emitted && site.snap === S.follow?.snap && site.line === S.follow.line);
  const nav = document.createElement('div');
  nav.className = 'toolbar source-links';
  nav.innerHTML = `<select aria-label="Values at source line ${line}" data-matches>${sites.map((site, i) => {
    const l = site.snap.lines[site.line];
    return `<option value="${i}" ${i === active ? 'selected' : ''}>${esc(site.fn)} · ${site.snap.ir && esc(site.snap.ir)} · ${esc(l.ref)} ${esc(opcodeOf(l.text))} · col ${site.column}${site.emitted ? ' · native' : ''}</option>`;
  }).join('')}</select><button class="btn sm" data-follow>Follow</button>
  <small class="dim">${sites.length} source match${sites.length === 1 ? '' : 'es'}</small>`;
  host.appendChild(nav);
  const select = nav.querySelector('select')!;
  const follow = () => {
    const site = sites[select.selectedIndex];
    if (!site || S.outputs.get(S.target) !== output || S.rev.stale) return;
    S.fn = site.fn;
    wb.emit('fn');
    wb.goTo(site.fn, site.step);
    wb.follow(site.fn, site.snap, site.line);
    wb.open('ir');
    wb.open('output');
  };
  select.onchange = follow;
  nav.querySelector('button')!.onclick = follow;
}
