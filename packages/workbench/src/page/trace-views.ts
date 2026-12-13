import type { FnStep, IRSnapshot, Stage } from '../adapter.ts';
import { diffLines, diffStats } from '../diff.ts';
import type { View } from './dock.ts';
import { instructionListing, operationTrail } from './instruction.ts';
import { highlight } from './md.ts';
import { esc, ms } from './ui.ts';
import { VList } from './vlist.ts';
import type { Workbench } from './app.ts';
import { empty, needProject, short, parseLoc } from './view-utils.ts';

export function traceViews(wb: Workbench): Record<string, View> {
  const S = wb.S;
  const V: Record<string, View> = {};

  // ---------- Passes: the compile's stages, and the traced function's steps ----------
  V.passes = {
    title: 'Passes',
    on: ['compile', 'output', 'fn', 'step'],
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
      el.innerHTML = `<div class="tabbody col"><div class="scroll"><details ${out?.trace.stages.length ? '' : 'open'}><summary class="padded">Stage timings (${stages.length})</summary><table class="rt stages"><tr><th>stage</th><th class="num">runs</th><th class="num">time</th><th></th></tr>${[...groups]
        .map(([g, list]) => `<tr class="grprow"><td colspan="2"><b>${esc(g)}</b></td><td class="num">${ms(list.reduce((n, s) => n + s.ms, 0))}</td><td></td></tr>` + list.map(s => `<tr><td>${esc(s.name)}</td><td class="num">${s.runs}</td><td class="num">${ms(s.ms)}</td><td class="barcell"><span class="bar" style="width:${((100 * s.ms) / max).toFixed(1)}%"></span></td></tr>`).join(''))
        .join('')}<tr class="grprow"><td><b>total</b></td><td></td><td class="num"><b>${ms(sum.ms + (out?.ms ?? 0))}</b></td><td></td></tr></table></details>
        ${fn ? `<h4 class="padded">${esc(fn)}: ${steps.length} steps, ${steps.filter(s => s.ir).length} with new IR <span class="dim">(${out ? `with ${esc(S.target)}'s backend` : `open Output for the ${esc(S.target)} backend's`})</span></h4><table class="rt steps">${steps.map((s, i) => `<tr class="clickable${i === cur ? ' sel' : ''}${s.changed ? '' : ' dim'}" data-step="${i}"><td class="num">${i}</td><td>${esc(s.group)}</td><td>${esc(s.stage)}</td><td>${s.removed ? '<span class="bad">removed</span>' : s.changed ? `changed${s.ir ? ` · ${s.ir.lines.length} lines` : ''}` : 'no change'}</td></tr>`).join('')}</table>` : '<p class="note padded">No traced function: name some in Settings.</p>'}</div></div>`;
      el.onclick = (e: MouseEvent) => {
        const r = (e.target as Element).closest<HTMLElement>('[data-step]');
        if (r && fn) {
          S.step.set(fn, +r.dataset.step!);
          wb.open('ir');
          wb.emit('step');
        }
      };
    },
  };

  // ---------- IR ----------
  let irList: VList | null = null;
  const fnPicker = () => {
    const fns = Object.keys(S.summary?.trace.functions ?? {});
    return `<select data-fnpick title="The traced functions (Settings names them)">${fns.map(f => `<option ${f === S.fn ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select>`;
  };
  const stepLabel = (s: FnStep, i: number) => `${i} ${s.group}/${s.stage}${s.ir ? '' : s.removed ? ' (removed)' : ' (no change)'}`;
  V.ir = {
    title: 'IR',
    on: ['compile', 'output', 'fn', 'step', 'select', 'loc', 'diff'],
    count: () => {
      const k = wb.stepIndex(S.fn);
      return k >= 0 ? `${k}/${wb.steps(S.fn).length - 1}` : '';
    },
    render(el) {
      if (!needProject(wb, el)) return;
      const sum = S.summary;
      if (!sum) return empty(el, 'Compile to see the IR of the traced functions after every pass.');
      if (!sum.ok) return empty(el, 'The compile failed: see Source and Console.');
      const fn = S.fn;
      const steps = wb.steps(fn);
      if (!fn || !steps.length)
        return empty(el, `No traced function in this compile. Settings names them (${esc(S.project!.spec.compile.trace.join(' ') || 'none')}); the program has ${sum.functions.length} functions, e.g. ${sum.functions.slice(0, 8).map(f => `<code>${esc(f.name)}</code>`).join(', ')}.`);
      const k = wb.stepIndex(fn);
      const { snap, at } = wb.snapshotAt(fn, k);
      const pinned = !!snap && S.baseline?.fn === snap.fn && S.baseline.ir === snap.ir;
      const prev = pinned ? { snap: S.baseline, at: -1 } : at > 0 ? wb.snapshotAt(fn, at - 1) : { snap: null as IRSnapshot | null, at: -1 };
      const step = steps[k];
      const changedIdx = steps.map((s, i) => (s.ir ? i : -1)).filter(i => i >= 0);
      const prevChanged = [...changedIdx].reverse().find(i => i < k);
      const nextChanged = changedIdx.find(i => i > k);
      const head = `<div class="toolbar">${fnPicker()}<select data-steppick>${steps.map((s, i) => `<option value="${i}" ${i === k ? 'selected' : ''}>${esc(stepLabel(s, i))}</option>`).join('')}</select><button class="btn sm" data-prev ${prevChanged === undefined ? 'disabled' : ''} title="The previous step that changed the function">◀</button><button class="btn sm" data-next ${nextChanged === undefined ? 'disabled' : ''} title="The next step that changed the function">▶</button><button class="btn sm" data-pin ${snap ? '' : 'disabled'} title="Keep this function for a diff after editing and recompiling">${pinned ? 'Unpin' : 'Pin'}</button><div class="seg sm"><button class="${S.diff ? '' : 'on'}" data-mode="ir">IR</button><button class="${S.diff ? 'on' : ''}" data-mode="diff" title="The changes this step made (to the IR before it)">diff</button></div><span class="sp"></span><span class="dim">${snap ? `${esc(snap.ir)} · ${snap.blocks.length} blocks · ${snap.lines.length} lines` : ''}</span></div>`;
      const wire = () => {
        el.querySelector<HTMLSelectElement>('[data-fnpick]')!.onchange = e => {
          S.fn = (e.target as HTMLSelectElement).value;
          wb.emit('fn');
        };
        el.querySelector<HTMLSelectElement>('[data-steppick]')!.onchange = e => {
          S.step.set(fn, +(e.target as HTMLSelectElement).value);
          wb.emit('step');
        };
        el.querySelector('.toolbar')!.addEventListener('click', e => {
          const t = e.target as Element;
          if (t.closest('[data-prev]') && prevChanged !== undefined) S.step.set(fn, prevChanged);
          else if (t.closest('[data-next]') && nextChanged !== undefined) S.step.set(fn, nextChanged);
          else if (t.closest('[data-pin]')) S.baseline = pinned ? null : snap;
          else if (t.closest('[data-mode]')) S.diff = (t.closest<HTMLElement>('[data-mode]')!.dataset.mode === 'diff');
          else return;
          wb.emit('step', 'diff');
        });
      };
      if (!snap) {
        el.innerHTML = `<div class="tabbody col">${head}<p class="empty padded">${step?.removed ? `${esc(fn)} was removed at this step (inlined everywhere it was called, then dead).` : 'No IR at this step.'}</p></div>`;
        return wire();
      }
      const selRef = S.sel && S.sel.fn === fn ? S.sel.ref : null;
      const locKey = S.loc ? `${S.loc.file}:${S.loc.line}` : null;
      const locOf = (l: { loc?: string }) => {
        const p = l.loc ? parseLoc(l.loc) : null;
        return p ? `${p.file}:${p.line}` : null;
      };
      const note = `<div class="ir-note dim">${esc(step.group)}/${esc(step.stage)}${at !== k ? ` (no change; the IR is step ${at}'s)` : ''}${S.diff && prev.snap ? pinned ? ' · against pinned IR' : ` · against step ${prev.at}` : ''}</div>`;
      if (S.diff && prev.snap) {
        const d = diffLines(
          prev.snap.lines.map(l => l.text),
          snap.lines.map(l => l.text),
        );
        const render = instructionListing(d.map(line => line.text));
        const st = diffStats(d);
        el.innerHTML = `<div class="tabbody col">${head}${note.replace('</div>', ` · <span class="good">+${st.added}</span> <span class="bad">−${st.removed}</span></div>`)}<div class="vlhost"></div></div>`;
        const firstChange = d.findIndex(o => o.op !== '=');
        irList = new VList(el.querySelector('.vlhost')!, {
          count: d.length,
          line: i => render(d[i].text),
          gutter: i => (d[i].op === '=' ? ' ' : d[i].op === '+' ? '+' : '−'),
          cls: i => (d[i].op === '+' ? 'add' : d[i].op === '-' ? 'del' : ''),
          at: firstChange >= 0 ? firstChange : undefined,
          onClick: i => {
            const b = d[i].b;
            if (b === undefined) return;
            const line = snap.lines[b];
            if (line.ref) void wb.select(snap.ir, fn, line.ref);
          },
        });
      } else {
        el.innerHTML = `<div class="tabbody col">${head}${note}<div class="vlhost"></div></div>`;
        const lines = snap.lines;
        const render = instructionListing(lines.map(line => line.text));
        const at0 = lines.findIndex(l => (selRef && l.ref === selRef) || (locKey !== null && locOf(l) === locKey));
        irList = new VList(el.querySelector('.vlhost')!, {
          count: lines.length,
          line: i => {
            const l = lines[i];
            const loc = l.loc ? parseLoc(l.loc) : null;
            return render(l.text) + (loc ? `<span class="loc" title="${esc(l.loc!)}">${esc(loc.file.replace(/^.*\//, ''))}:${loc.line}</span>` : '');
          },
          cls: i => {
            const l = lines[i];
            return `${selRef && l.ref === selRef ? 'sel' : ''}${locKey !== null && locOf(l) === locKey ? ' hl' : ''}${l.block !== undefined && lines[i].text.endsWith(':') ? ' blk' : ''}`;
          },
          at: at0 >= 0 ? at0 : undefined,
          onClick: (i, e) => {
            const l = lines[i];
            if ((e.target as Element).closest('.loc') && l.loc) {
              const p = parseLoc(l.loc);
              if (p) {
                S.loc = { file: p.file, line: p.line };
                S.file = p.file;
                wb.open('source');
                wb.emit('source', 'loc');
              }
              return;
            }
            if (l.loc) {
              const p = parseLoc(l.loc);
              if (p) S.loc = { file: p.file, line: p.line };
            }
            if (l.ref) void wb.select(snap.ir, fn, l.ref);
            else wb.emit('loc');
          },
        });
      }
      wire();
    },
  };

  // ---------- CFG ----------
  V.cfg = {
    title: 'CFG',
    on: ['compile', 'output', 'fn', 'step', 'theme', 'select'],
    render(el) {
      if (!needProject(wb, el)) return;
      const { snap } = wb.snapshotAt(S.fn, wb.stepIndex(S.fn));
      if (!snap) return empty(el, 'Compile, and pick a traced function in IR: its control-flow graph at the step shown there is drawn here.');
      if (snap.blocks.length > 250) return empty(el, `${esc(snap.fn)} has ${snap.blocks.length} blocks at this step: too many to draw. The IR view lists them.`);
      el.innerHTML = `<div class="tabbody col"><div class="toolbar"><b>${esc(snap.fn)}</b><span class="dim">${esc(snap.ir)} · ${snap.blocks.length} blocks · dashed: back edge</span></div><div class="scroll graphscroll">${cfgSvg(snap, S.sel?.ref ?? null)}</div></div>`;
      el.querySelector('svg')!.addEventListener('click', e => {
        const t = (e.target as Element).closest<SVGElement>('[data-ref]');
        if (t && S.fn) void wb.select(snap.ir, S.fn, t.dataset.ref!);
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
      if (!sel) return empty(el, 'Click a value in the IR view (or a node in the CFG): where it came from shows here: the passes and rules that made and changed it (the toolkit records them), the values it was made from, back to the source line.');
      const L = S.lineage;
      if (!L) {
        el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="doc related"><h4>${esc(sel.ref)} in ${esc(sel.fn)}</h4><p class="${S.lineageError ? 'bad' : 'dim'}">${esc(S.lineageError ?? 'asking the compiler…')}</p>${S.lineageError ? '<p class="note">Lineage reads the IR retained by the compiler for this revision. A value an earlier pass removed is not in it.</p>' : ''}</div></div></div>`;
        return;
      }
      const ref = (r: string) => `<button class="nid" data-ref="${esc(r)}">${esc(r)}</button>`;
      el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="doc related">
        <h4>${esc(sel.ir)} · ${esc(L.fn)} · ${esc(L.ref)}</h4><pre class="src">${highlight(L.text, 'ir')}</pre>
        ${operationTrail(L.rows)}
        <h4>Made from <span class="dim">newest first, back to the source</span></h4><table class="rt">${L.rows.map(r => `<tr><td>${esc(r.ir)}</td><td class="mono">${r.ir === 'source' ? `<a href="#" data-src="${esc(r.how)}">${esc(r.text)}</a>` : highlight(r.text, 'ir')}</td><td class="dim">${esc(r.how)}</td></tr>`).join('')}</table>
        <h4>History</h4>${L.history.length ? `<ul>${L.history.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : '<p class="dim">nothing recorded</p>'}
        <h4>Uses <span class="dim">${L.uses.length}</span></h4><p class="refs">${L.uses.slice(0, 40).map(ref).join(' ') || '<span class="dim">none</span>'}</p>
        <h4>Arguments</h4><p class="refs">${L.args.map(ref).join(' ') || '<span class="dim">none</span>'}</p>
      </div></div></div>`;
      el.onclick = (e: MouseEvent) => {
        const t = e.target as Element;
        const r = t.closest<HTMLElement>('[data-ref]');
        if (r) return void wb.select(sel.ir, sel.fn, r.dataset.ref!);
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
export function cfgSvg(snap: IRSnapshot, selRef: string | null): string {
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
    const sel = lines.some(l => l.ref && l.ref === selRef);
    svg += `<g class="node${sel ? ' sel' : ''}"><rect x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}"/><text x="${a.x + 8}" y="${a.y + 14}" class="bid">${esc(bl.name)}</text>${shown
      .map((l, i) => `<text x="${a.x + 8}" y="${a.y + 28 + i * lh}" class="st${l.ref && l.ref === selRef ? ' on' : ''}"${l.ref ? ` data-ref="${esc(l.ref)}"` : ''}>${esc(short(l.text.trim(), 38))}</text>`)
      .join('')}${lines.length > maxLines ? `<text x="${a.x + 8}" y="${a.y + 28 + maxLines * lh}" class="st dim">… ${lines.length - maxLines} more</text>` : ''}</g>`;
  });
  return `<svg class="graph cfg" width="${width + 60}" height="${y}" viewBox="0 0 ${width + 60} ${y}">${svg}</svg>`;
}
