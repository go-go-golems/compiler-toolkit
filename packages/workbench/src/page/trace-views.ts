import type { IRSnapshot, Stage } from '../adapter.ts';
import { compare } from '../compare.ts';
import type { TrackStep } from '../compare.ts';
import type { View } from './dock.ts';
import { opcodeHtml, operationTrail } from './instruction.ts';
import { irView } from './ir-view.ts';
import { highlight } from './md.ts';
import { esc, ms } from './ui.ts';
import type { Workbench } from './app.ts';
import { empty, needProject, short, parseLoc } from './view-utils.ts';

const DID: Record<TrackStep['did'], string> = { start: 'from here', same: '', absent: '', changed: 'changed', moved: 'moved', created: 'created', replaced: 'replaced by', removed: 'removed' };

export function traceViews(wb: Workbench): Record<string, View> {
  const S = wb.S;
  const V: Record<string, View> = {};

  // ---------- Passes: the compile's stages, and the traced function's steps ----------
  V.passes = {
    title: 'Passes',
    on: ['compile', 'output', 'fn', 'step', 'select'],
    count: () => S.summary ? S.summary.trace.stages.length + (S.outputs.get(S.target)?.trace.stages.length ?? 0) : '',
    render(el) {
      if (!needProject(wb, el)) return;
      const sum = S.summary;
      if (!sum) return empty(el, 'Compile (the header, or Ctrl+Enter) to see the stages and passes, with their times.');
      const out = S.outputs.get(S.target);
      const stages: Stage[] = [...sum.trace.stages, ...(out?.trace.stages ?? [])];
      const max = stages.reduce((max, s) => Math.max(max, s.ms), 1);
      const groups = new Map<string, Stage[]>();
      for (const s of stages) {
        if (!groups.has(s.group)) groups.set(s.group, []);
        groups.get(s.group)!.push(s);
      }
      const fn = S.fn;
      const steps = wb.steps(fn);
      const cur = wb.stepIndex(fn);
      // what each step changed, and what it did to the followed value
      const path = wb.path();
      const tally = new Map<number, string>();
      const value = new Map<number, string>();
      wb.changes(fn).forEach(({ step, snap }, i, all) => {
        if (i) {
          const { counts: n } = compare(all[i - 1].snap, snap);
          tally.set(step, ([['changed', '~', n.changed], ['added', '+', n.added], ['removed', '−', n.removed], ['moved', '↕', n.moved]] as const).map(([what, mark, count]) => `<td class="num m-${what}">${count ? mark + count : ''}</td>`).join(''));
        }
        const p = path?.[i];
        if (p && p.did !== 'absent' && p.did !== 'same') {
          const line = p.line === undefined ? null : snap.lines[p.line].text;
          value.set(step, `<span title="${esc(line?.trim() ?? '')}">${esc(DID[p.did])} ${line ? opcodeHtml(line) : ''}</span>`);
        }
      });
      const open = el.querySelector<HTMLDetailsElement>('details')?.open;
      const top = el.querySelector('.scroll')?.scrollTop;
      el.innerHTML = `<div class="tabbody col"><div class="scroll"><details ${open ?? !out?.trace.stages.length ? 'open' : ''}><summary class="padded">Stage timings (${stages.length})</summary><table class="rt stages"><tr><th>stage</th><th class="num">runs</th><th class="num">time</th><th></th></tr>${[...groups]
        .map(([g, list]) => `<tr class="grprow"><td colspan="2"><b>${esc(g)}</b></td><td class="num">${ms(list.reduce((n, s) => n + s.ms, 0))}</td><td></td></tr>` + list.map(s => `<tr><td>${esc(s.name)}</td><td class="num">${s.runs}</td><td class="num">${ms(s.ms)}</td><td class="barcell"><span class="bar" style="width:${((100 * s.ms) / max).toFixed(1)}%"></span></td></tr>`).join(''))
        .join('')}<tr class="grprow"><td><b>total</b></td><td></td><td class="num"><b>${ms(sum.ms + (out?.ms ?? 0))}</b></td><td></td></tr></table></details>
        ${fn ? `<h4 class="padded">${esc(fn)}: ${steps.length} steps, ${steps.filter(s => s.ir).length} with new IR <span class="dim">(${out ? `with ${esc(S.target)}'s backend` : `open Output for the ${esc(S.target)} backend's`})</span></h4><table class="rt steps"><tr><th class="num">step</th><th></th><th>pass</th><th class="num">lines</th><th colspan="4">changed, added, removed, moved</th><th>${path ? 'the followed value' : ''}</th></tr>${steps.map((s, i) => `<tr class="clickable${i === cur ? ' sel' : ''}${s.changed ? '' : ' dim'}" data-step="${i}"><td class="num">${i}</td><td>${esc(s.group)}</td><td><button class="plain" data-focus="pass-${i}"${i === cur ? ' aria-current="step"' : ''}>${esc(s.stage)}</button></td><td class="num">${s.ir ? s.ir.lines.length : ''}</td>${s.removed ? '<td colspan="4" class="bad">function removed</td>' : tally.get(i) ?? `<td colspan="4">${s.changed ? '' : 'no change'}</td>`}<td>${value.get(i) ?? ''}</td></tr>`).join('')}</table>` : '<p class="note padded">No traced function: name some in Settings.</p>'}</div></div>`;
      if (top) el.querySelector('.scroll')!.scrollTop = top;
      el.onclick = (e: MouseEvent) => {
        const r = (e.target as Element).closest<HTMLElement>('[data-step]');
        if (r && fn) {
          wb.open('ir');
          wb.goTo(fn, +r.dataset.step!);
        }
      };
    },
  };

  V.ir = irView(wb);

  // ---------- CFG ----------
  V.cfg = {
    title: 'CFG',
    on: ['compile', 'output', 'fn', 'step', 'theme', 'select'],
    render(el) {
      if (!needProject(wb, el)) return;
      const { snap } = wb.snapshotAt(S.fn, wb.stepIndex(S.fn));
      if (!snap) return empty(el, 'Compile, and pick a traced function in IR: its control-flow graph at the step shown there is drawn here.');
      if (snap.blocks.length > 250) return empty(el, `${esc(snap.fn)} has ${snap.blocks.length} blocks at this step: too many to draw. The IR view lists them.`);
      el.innerHTML = `<div class="tabbody col"><div class="toolbar"><b>${esc(snap.fn)}</b><span class="dim">${esc(snap.ir)} · ${snap.blocks.length} blocks · dashed: back edge</span></div><div class="scroll graphscroll">${cfgSvg(snap, S.sel?.line ?? null)}</div></div>`;
      el.querySelector('svg')!.addEventListener('click', e => {
        const t = (e.target as Element).closest<SVGElement>('[data-line]');
        if (t && S.fn) wb.follow(S.fn, snap, +t.dataset.line!);
      });
    },
  };

  // ---------- Lineage ----------
  V.lineage = {
    title: 'Lineage',
    on: ['select', 'compile'],
    render(el) {
      if (!needProject(wb, el)) return;
      const sel = S.sel;
      if (!sel && S.follow) return empty(el, 'The followed value is not in the IR at this step. Step back in IR to see it.');
      if (!sel) return empty(el, 'Click a value in the IR view (or a node in the CFG): where it came from shows here: the passes and rules that made and changed it (the toolkit records them), the values it was made from, back to the source line.');
      const L = S.lineage;
      if (!L) {
        el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="doc related"><h4>${esc(sel.ref)} in ${esc(sel.fn)}</h4><p class="${S.lineageError ? 'bad' : 'dim'}">${esc(S.lineageError ?? 'asking the compiler…')}</p>${S.lineageError ? '<p class="note">Lineage reads the IR retained by the compiler for this revision. A value an earlier pass removed is not in it.</p>' : ''}</div></div></div>`;
        return;
      }
      const ref = (r: string) => `<button class="nid" data-focus="ref-${esc(r)}" data-ref="${esc(r)}">${esc(r)}</button>`;
      el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="doc related">
        <button class="btn sm back" data-back data-focus="back" title="Return to the listing (Escape)">← IR</button><h4>${esc(sel.ir)} · ${esc(L.fn)} · ${esc(L.ref)}</h4><pre class="src">${highlight(L.text, 'ir')}</pre>
        ${operationTrail(L.rows)}
        <h4>Made from <span class="dim">newest first, back to the source</span></h4><table class="rt">${L.rows.map(r => `<tr><td>${esc(r.ir)}</td><td class="mono">${r.ir === 'source' ? `<a href="#" data-src="${esc(r.how)}">${esc(r.text)}</a>` : highlight(r.text, 'ir')}</td><td class="dim">${esc(r.how)}</td></tr>`).join('')}</table>
        <h4>History</h4>${L.history.length ? `<ul>${L.history.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : '<p class="dim">nothing recorded</p>'}
        <h4>Uses <span class="dim">${L.uses.length}</span></h4><p class="refs">${L.uses.slice(0, 40).map(ref).join(' ') || '<span class="dim">none</span>'}</p>
        <h4>Arguments</h4><p class="refs">${L.args.map(ref).join(' ') || '<span class="dim">none</span>'}</p>
      </div></div></div>`;
      el.onclick = (e: MouseEvent) => {
        const t = e.target as Element;
        const r = t.closest<HTMLElement>('[data-ref]');
        if (r) return wb.select(r.dataset.ref!);
        if (t.closest('[data-back]')) return wb.dock.focus('ir');
        const s = t.closest<HTMLElement>('[data-src]');
        if (s) {
          e.preventDefault();
          const p = parseLoc(s.dataset.src!);
          if (p) {
            S.loc = { file: p.file, line: p.line };
            S.file = p.file;
            wb.open('source');
            wb.emit('source', 'loc');
          }
        }
      };
    },
  };

  return V;
}

/** the CFG as SVG: layers by the longest path over forward edges in reverse postorder (IRWB's layout) */
export function cfgSvg(snap: IRSnapshot, selected: number | null): string {
  const blocks = snap.blocks;
  const byName = new Map(blocks.map((b, i) => [b.name, i]));
  const succ = blocks.map(b => b.succs.map(s => byName.get(s)).filter((x): x is number => x !== undefined));
  const seen = new Set<number>();
  const order: number[] = [];
  const dfs = (i: number) => {
    if (seen.has(i)) return;
    seen.add(i);
    for (const s of succ[i]) dfs(s);
    order.push(i);
  };
  if (blocks.length) dfs(0);
  blocks.forEach((_, i) => dfs(i));
  order.reverse();
  const pos = new Map(order.map((b, i) => [b, i]));
  const layer = new Map<number, number>(order.map(b => [b, 0]));
  for (const b of order) for (const s of succ[b]) if (pos.get(s)! > pos.get(b)!) layer.set(s, Math.max(layer.get(s)!, layer.get(b)! + 1));
  const rows: number[][] = [];
  for (const b of order) (rows[layer.get(b)!] ??= []).push(b);
  // the lines of each block (its values, after its label line)
  const body = blocks.map((b, i) => {
    const end = i + 1 < blocks.length ? blocks[i + 1].line : snap.lines.length - 1;
    return snap.lines.slice(b.line + 1, end);
  });
  const W = 250;
  const gapX = 40;
  const gapY = 44;
  const lh = 13;
  const maxLines = 14;
  const box = new Map<number, { x: number; y: number; w: number; h: number }>();
  let y = 16;
  let width = 0;
  for (const row of rows) {
    if (!row) continue;
    const hs = row.map(b => 22 + lh * Math.min(maxLines + 1, Math.max(1, body[b].length)));
    row.forEach((b, i) => box.set(b, { x: 16 + i * (W + gapX), y, w: W, h: hs[i] }));
    width = Math.max(width, 16 + row.length * (W + gapX));
    y += Math.max(...hs) + gapY;
  }
  let svg = '';
  blocks.forEach((_, b) => {
    const a = box.get(b)!;
    succ[b].forEach((s, k) => {
      const c = box.get(s)!;
      const back = pos.get(s)! <= pos.get(b)!;
      const sx = a.x + a.w / 2 + (succ[b].length > 1 ? (k ? 30 : -30) : 0);
      const sy = a.y + a.h;
      const d = back
        ? `M${a.x + a.w} ${a.y + a.h - 8} C${Math.max(a.x, c.x) + W + 18 + 6 * k} ${a.y + a.h - 8} ${Math.max(a.x, c.x) + W + 18 + 6 * k} ${c.y + 10} ${c.x + c.w} ${c.y + 10}`
        : `M${sx} ${sy} C${sx} ${sy + 22} ${c.x + c.w / 2} ${c.y - 22} ${c.x + c.w / 2} ${c.y}`;
      svg += `<g class="edge${back ? ' dash' : ''}"><path d="${d}"/><path d="M${back ? c.x + c.w : c.x + c.w / 2} ${back ? c.y + 10 : c.y} l${back ? '5 -4 m0 8 l-5 -4' : '-4 -6 m8 0 l-4 6'}"/></g>`;
    });
  });
  blocks.forEach((bl, b) => {
    const a = box.get(b)!;
    const lines = body[b];
    const shown = lines.slice(0, maxLines);
    const sel = selected !== null && selected > bl.line && selected <= bl.line + lines.length;
    svg += `<g class="node${sel ? ' sel' : ''}"><rect x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}"/><text x="${a.x + 8}" y="${a.y + 14}" class="bid">${esc(bl.name)}</text>${shown
      .map((l, i) => `<text x="${a.x + 8}" y="${a.y + 28 + i * lh}" class="st${bl.line + 1 + i === selected ? ' on' : ''}"${l.ref ? ` data-line="${bl.line + 1 + i}"` : ''}>${esc(short(l.text.trim(), 38))}</text>`)
      .join('')}${lines.length > maxLines ? `<text x="${a.x + 8}" y="${a.y + 28 + maxLines * lh}" class="st dim">… ${lines.length - maxLines} more</text>` : ''}</g>`;
  });
  return `<svg class="graph cfg" width="${width + 60}" height="${y}" viewBox="0 0 ${width + 60} ${y}">${svg}</svg>`;
}
