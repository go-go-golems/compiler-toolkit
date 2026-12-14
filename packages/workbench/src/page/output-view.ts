// output-view.ts — the Output view: the code a target makes, one function at a time. Columns, branch arrows and function
// scope come from the text (listing.ts). Where the backend recorded them (OutputResult.code), a line is linked to the
// value it was emitted for. The followed value is the workbench's, shared with the IR view. The cursor is this view's.
import type { OutputResult } from '../adapter.ts';
import type { View } from './dock.ts';
import type { Workbench } from './app.ts';
import { highlight } from './md.ts';
import { instructionHtml } from './instruction.ts';
import { functionRange, jumpsOf, kindOf, lanesOf, linesOf, parseRow, shortLabels, writerOf } from './listing.ts';
import type { Jump, Lane, Row } from './listing.ts';
import { bytes, esc, ms, store } from './ui.ts';
import { empty, needProject, parseLoc } from './view-utils.ts';
import { VList } from './vlist.ts';

const LANES = 6;
const STEP = 7; // pixels between two lanes
const PARTS: Record<string, string> = {
  prologue: 'prologue · makes the frame and saves registers', epilogue: 'epilogue · restores the saved registers',
  copy: 'copy · moves a value to where the next block expects it', 'slow path': 'slow path · runs only when the fast check fails', trap: 'trap · stops the program with an error',
};

interface Shown {
  key: string;
  output: OutputResult;
  el: HTMLElement;
  list: VList;
  fn: string;
  first: number;
  rows: Row[];
  jumps: Jump[];
  lanes: Lane[];
  /** the mnemonic column, in characters */
  width: number;
}

export function outputView(wb: Workbench): View {
  const S = wb.S;
  const prefix = wb.cfg.namespace + 'wb.output.';
  let wholeModule = false;
  let comments = store.get(prefix + 'comments') !== '0';
  /** a function picked here that the compile does not trace */
  let other: { fn: string; under: string | null } | null = null;
  let shown: Shown | null = null;
  /** the listing line being read */
  let cursor: { output: OutputResult; line: number } | null = null;
  /** the followed value this view has already moved its cursor for */
  let seen: { follow: unknown; output: OutputResult } | null = null;

  const at = (v: Shown): number => (cursor?.output === v.output ? cursor.line - v.first : -1);
  const lastSnapshot = () => {
    const changes = wb.changes(S.fn);
    return changes[changes.length - 1]?.snap;
  };
  /** the first recorded value of a line, as a line of the function's last snapshot */
  const valueOf = (o: OutputResult, line: number): number | undefined => {
    const ids = o.code?.[line]?.values;
    const k = ids ? (lastSnapshot()?.lines.findIndex(l => l.id !== undefined && ids.includes(l.id)) ?? -1) : -1;
    return k < 0 ? undefined : k;
  };
  const traced = (v: Shown) => !!v.output.code && v.fn === S.fn && !wholeModule;

  /** put the cursor on a row; a value's row makes it the followed one, unless it already belongs to that */
  function pick(v: Shown, row: number): void {
    cursor = { output: v.output, line: v.first + row };
    const value = traced(v) ? valueOf(v.output, v.first + row) : undefined;
    if (value !== undefined && !wb.code()?.lines.includes(v.first + row)) {
      wb.follow(v.fn, lastSnapshot()!, value);
      return;
    }
    update(v);
  }

  function flow(v: Shown, i: number): string {
    if (!v.lanes.length) return '';
    const W = (Math.max(...v.lanes.map(l => l.lane)) + 1) * STEP + 8;
    const now = at(v);
    let out = '';
    for (const g of v.lanes) {
      if (i < g.lo || i > g.hi) continue;
      const x = W - 8 - g.lane * STEP - 0.5;
      const start = i === g.to || g.from.includes(i);
      const cls = [g.from[0] >= g.to ? 'loop' : '', now === g.to || g.from.includes(now) ? 'on' : ''].join(' ').trim();
      let d = i === g.lo ? `M${x} 8V16` : i === g.hi ? `M${x} 0V8` : `M${x} 0V16`;
      if (g.lo === g.hi) d = `M${x} 8`;
      if (start) d += `M${x} 8H${W - 2}`;
      if (i === g.to) d += `M${W - 5} 5L${W - 2} 8L${W - 5} 11`;
      out += `<path class="${cls}" d="${d}"/>`;
    }
    return `<svg class="asm-flow" width="${W}" height="16" aria-hidden="true">${out}</svg>`;
  }

  function rowHtml(v: Shown, i: number): string {
    const line = v.first + i;
    const r = v.rows[i];
    const note = v.output.notes?.[line];
    const code = v.output.code?.[line];
    const lang = S.target === 'wasm' ? 'wat' : 'asm';
    const text = wholeModule ? r.args : shortLabels(r.args);
    const body = r.kind === 'code'
      ? `${r.at === undefined ? '' : `<span class="asm-at">${r.at}</span>`}<span class="ir-mnemonic" style="width:${v.width + 1}ch"><b class="ir-op ir-${kindOf(r)}">${esc(r.op)}</b></span><span class="ir-args">${highlight(text, lang)}</span>`
      : highlight(text, lang);
    const said = note && comments && v.output.symbols ? `<span class="asm-comment"># ${esc(note.help)}</span>` : '';
    const to = code?.target === undefined ? undefined : v.rows[code.target - v.first]?.at;
    const p = parseLoc(note?.loc ?? '');
    // a block's label needs no second comment, and a source line only where it changes
    const before = i ? v.output.notes?.[line - 1]?.loc?.replace(/:\d+$/, '') : undefined;
    const loc = p && note!.loc!.replace(/:\d+$/, '') !== before ? `<span class="loc" title="${esc(note!.loc!)}">${esc(p.file.replace(/^.*\//, ''))}:${p.line}</span>` : '';
    return flow(v, i) + body + (to === undefined ? '' : ` <span class="dim">→ ${to}</span>`) + said + loc;
  }

  function inspector(v: Shown, host: HTMLElement): void {
    const i = at(v);
    const r = v.rows[i];
    const followed = v.fn === S.fn ? wb.code() : null;
    const own = followed?.lines;
    const key = (k: string, what: string) => `<kbd>${k}</kbd> ${what}`;
    const button = (focus: string, label: string, title: string, off = false) => `<button class="btn sm" data-focus="${focus}" title="${esc(title)}" ${off ? 'disabled' : ''}>${label}</button>`;
    const goRow = (row: number, label: string, title = '') => `<button class="nid" data-row="${row}" title="${esc(title)}">${esc(label)}</button>`;
    if (!r) {
      const none = own && !own.length && S.follow ? '<p>No instruction was recorded for the followed value. It may be part of another one, such as a constant in an immediate, or removed.</p>' : '';
      host.innerHTML = `${none}<p class="dim">Pick a line to read it${v.output.code ? ' and to follow the value it computes' : ''}.</p><p class="ir-keys dim">${[key('↑ ↓', 'select'), ...(v.output.code ? [key('n N', "the value's next line")] : []), key('Enter', 'follow a branch'), key('i', 'IR'), key('s', 'source')].join('<i></i>')}</p>`;
      return;
    }
    const line = v.first + i;
    const code = v.output.code?.[line];
    const note = v.output.notes?.[line];
    const out = v.jumps.filter(j => j.from === i);
    const into = v.jumps.filter(j => j.to === i);
    const name = (row: number) => (v.rows[row].at !== undefined ? `${v.rows[row].at} ${v.rows[row].op}` : shortLabels(v.rows[row].kind === 'label' ? v.rows[row].args.replace(/:$/, '') : `${v.rows[row].op} ${v.rows[row].args}`));
    const value = traced(v) ? valueOf(v.output, line) : undefined;
    const snap = lastSnapshot();
    const said = [code?.does && shortLabels(code.does), note?.help].filter(Boolean).map(x => esc(x!)).join(' · ');
    const part = code?.part ? `<span class="asm-part">${esc(PARTS[code.part] ?? code.part)}</span>` : '';
    const index = own ? own.indexOf(line) : -1;
    const contributors = traced(v) && snap && (code?.values?.length ?? 0) > 1
      ? snap.lines.flatMap((l, i) => l.id !== undefined && code!.values!.includes(l.id)
        ? [`<button class="lab-link" data-contributor="${i}">${esc(l.ref ?? l.text.trim())}</button>`] : []).join(' ')
      : '';
    const whose = value !== undefined
      ? `<small>for</small> ${instructionHtml(snap!.lines[value].text)}`
      : traced(v) ? (part || r.kind !== 'code' ? '' : '<span class="dim">Recorded for no value of the IR.</span>')
        : v.output.code ? '<span class="dim">Values are recorded for the traced functions. Settings names them.</span>'
          : `<span class="dim">${esc(S.target)} does not record which value a line is for.</span>`;
    const reads = code?.reads?.filter(x => x !== 'zero') ?? [];
    const regs = reads.map(reg => {
      const w = writerOf(v.rows, v.output.code!, v.first, i, reg);
      return w === null ? `<span class="nid off" title="Written before this block">${esc(reg)}</span>` : goRow(w, `${reg} ← ${v.rows[w].op}`, `Written by: ${shortLabels(`${v.rows[w].op} ${v.rows[w].args}`)}`);
    });
    const groups = [
      regs.length ? `<span class="ir-links"><small>reads</small>${regs.join('')}</span>` : '',
      code?.writes?.length ? `<span class="ir-links"><small>writes</small>${code.writes.map(w => `<span class="nid off">${esc(w)}</span>`).join('')}</span>` : '',
      out.length ? `<span class="ir-links"><small>goes to</small>${out.map(j => goRow(j.to, name(j.to), 'Follow the branch (Enter)')).join('')}</span>` : '',
      into.length ? `<span class="ir-links"><small>reached from</small>${into.slice(0, 8).map(j => goRow(j.from, name(j.from))).join('')}${into.length > 8 ? `<span class="dim">${into.length - 8} more</span>` : ''}</span>` : '',
    ].join('');
    const loc = parseLoc(note?.loc ?? (value === undefined ? '' : snap!.lines[value].loc) ?? '');
    const links = `<span class="ir-links"><small>go to</small>${loc ? button('source', `${esc(loc.file.replace(/^.*\//, ''))}:${loc.line}`, 'The source line (s)') : ''}${value === undefined ? '' : button('ir', 'IR', 'The value in the IR view (i)') + button('lineage', 'Lineage', 'Where the value came from (l)')}</span>`;
    host.innerHTML = `<p class="ir-what"><b class="ir-op ir-${kindOf(r)}">${esc(r.op)}</b> ${highlight(shortLabels(r.args), 'asm')} ${said ? `<span class="asm-does">${said}</span>` : ''}</p>
      <p class="ir-what">${whose} ${part}${index >= 0 && own!.length > 1 ? ` <span class="dim">line ${index + 1} of ${own!.length} for the followed value</span>` : ''}</p>
      <div class="ir-linkrow">${contributors}${groups}${loc || value !== undefined ? links : ''}</div>`;
  }

  function update(v: Shown): void {
    v.list.redraw();
    inspector(v, v.el.querySelector('.ir-inspect')!);
    const i = at(v);
    if (i >= 0) v.list.scrollTo(i);
  }

  /** the followed value changed elsewhere: go to its first line */
  function arrive(v: Shown): void {
    const followed = v.fn === S.fn ? wb.code() : null;
    const own = followed?.lines;
    if (seen?.follow === S.follow && seen.output === v.output) return;
    seen = { follow: S.follow, output: v.output };
    if (!own || (cursor?.output === v.output && own.includes(cursor.line))) return;
    cursor = followed!.main === undefined ? null : { output: v.output, line: followed!.main };
  }

  /** show the followed value in the IR: at the last step, when the step shown does not have it */
  function goIR(): void {
    const changes = wb.changes(S.fn);
    if (S.follow && !S.sel && changes.length) wb.goTo(S.fn!, changes[changes.length - 1].step);
    wb.dock.focus('ir');
  }

  function goSource(v: Shown): void {
    const line = v.first + at(v);
    const value = traced(v) ? valueOf(v.output, line) : undefined;
    const loc = parseLoc(v.output.notes?.[line]?.loc ?? (value === undefined ? '' : lastSnapshot()!.lines[value].loc) ?? '');
    if (!loc) return;
    S.file = loc.file;
    S.loc = loc;
    wb.open('source');
    wb.emit('source', 'loc');
    wb.dock.focus('source');
  }

  function onKey(e: KeyboardEvent): boolean {
    const v = shown;
    if (!v || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest('select, input')) return false;
    const i = at(v);
    const last = v.rows.length - 1;
    const from = i < 0 ? Math.floor(v.list.el.scrollTop / v.list.h) - 1 : i;
    const go = (row: number) => (pick(v, Math.max(0, Math.min(last, row))), true);
    if ((e.target as Element).closest('.vl') && !e.shiftKey)
      switch (e.key) {
        case 'ArrowDown': return go(from + 1);
        case 'ArrowUp': return go(from - 1);
        case 'PageDown': return go(from + v.list.page);
        case 'PageUp': return go(from - v.list.page);
        case 'Home': return go(0);
        case 'End': return go(last);
        case 'Enter': {
          const j = v.jumps.find(j => j.from === i);
          return j ? go(j.to) : false;
        }
      }
    switch (e.key) {
      case 'n': case 'N': {
        const own = (v.fn === S.fn && wb.code()?.lines) || [];
        const line = v.first + from;
        const to = e.key === 'n' ? own.find(l => l > line) ?? own[0] : [...own].reverse().find(l => l < line) ?? own[own.length - 1];
        return to === undefined ? true : go(to - v.first);
      }
      case 'i': return goIR(), true;
      case 'l': return S.follow ? (wb.dock.focus('lineage'), true) : false;
      case 's': return goSource(v), true;
    }
    return false;
  }

  return {
    title: 'Output',
    on: ['compile', 'output', 'fn', 'select'],
    count: () => S.target,
    render(el) {
      if (!needProject(wb, el)) return;
      if (!S.summary) return empty(el, 'Compile first; the output for the target in the header is made when this view shows it.');
      if (!S.summary.ok) return empty(el, 'The compile failed.');
      const o = S.outputs.get(S.target);
      const seg = `<div class="seg sm">${wb.targets.map(t => `<button class="${t.id === S.target ? 'on' : ''}" data-target="${esc(t.id)}" title="${esc(t.about)}">${esc(t.title)}</button>`).join('')}</div>`;
      const wire = () =>
        el.querySelector('.seg')?.addEventListener('click', e => {
          const b = (e.target as Element).closest<HTMLElement>('[data-target]');
          if (b) wb.setTarget(b.dataset.target!);
        });
      if (!o) {
        shown = null;
        el.innerHTML = `<div class="tabbody col"><div class="toolbar">${seg}</div><p class="empty padded">Making the ${esc(S.target)} output…</p></div>`;
        wire();
        const pending = el.querySelector('.empty')!;
        void wb.output(S.target).catch(e => {
          pending.innerHTML = `<span class="bad">${esc((e as Error).message.split('\n')[0])}</span>`;
        });
        return;
      }
      if (other && other.under !== S.fn) other = null;
      const fn = other?.fn ?? S.fn ?? '';
      const range = functionRange(o, fn);
      const single = !!range && !wholeModule;
      const key = JSON.stringify([fn, single, S.target, wb.targets.map(t => t.id)]);
      if (shown && shown.key === key && shown.output === o && el.contains(shown.el)) {
        const held = document.activeElement?.closest<HTMLElement>('.ir-inspect [data-focus], .ir-inspect [data-row]');
        arrive(shown);
        update(shown);
        if (held && !held.isConnected) shown.list.el.focus({ preventScroll: true });
        return;
      }
      const lines = linesOf(o);
      const first = single ? range.start : 0;
      const last = single ? range.end : lines.length;
      const rows = lines.slice(first, last).map(l => parseRow(l, S.target));
      const jumps = single ? jumpsOf(rows, o.code, first) : [];
      // a branch to a trap or a slow path is an exit, not the function's shape
      const side = (i: number) => o.code?.[first + i]?.part === 'trap' || o.code?.[first + i]?.part === 'slow path';
      const lanes = lanesOf(jumps.filter(j => !side(j.to) && !side(j.from)), LANES);
      const symbol = range ? o.symbols?.[range.start] : undefined;
      const count = rows.filter(r => r.kind === 'code').length;
      const fns = Object.keys(o.index).sort();
      el.innerHTML = `<div class="tabbody col outputview"><div class="toolbar">${seg}<select data-jump data-focus="fn" aria-label="Function" title="Go to a function">
          <option value="">function…</option>${fns.map(f => `<option ${f === fn ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select>
          ${range ? `<div class="seg sm"><button data-scope="function" class="${single ? 'on' : ''}" aria-pressed="${single}">Function</button><button data-scope="module" class="${single ? '' : 'on'}" aria-pressed="${!single}">Whole module</button></div>` : ''}
          ${o.symbols ? `<label class="chk"><input type="checkbox" data-comments ${comments ? 'checked' : ''}> Comments</label>` : ''}
          <span class="sp"></span><span class="dim">${symbol ? `${esc(symbol.name)} · +0x${symbol.offset.toString(16)} · ` : ''}${count ? `${count.toLocaleString('en')} instructions` : `${rows.length.toLocaleString('en')} lines`}${o.binary ? ` · ${bytes(o.binary.length)} image` : ''} · ${ms(o.ms)}</span>
          </div><div class="vlhost"></div><div class="ir-inspect"></div></div>`;
      wire();
      const body = el.querySelector<HTMLElement>('.tabbody')!;
      const v: Shown = {
        key, output: o, el: body, list: null!, fn, first, rows, jumps, lanes,
        width: Math.min(single && S.target === 'bytecode' ? 24 : 10, rows.reduce((w, r) => Math.max(w, r.op.length), 0)),
      };
      shown = v;
      arrive(v);
      const start = range ? range.start - first : 0;
      v.list = new VList(el.querySelector('.vlhost')!, {
        count: rows.length,
        label: `${fn} on ${S.target}`,
        selected: () => at(v),
        line: i => rowHtml(v, i),
        gutter: i => String(i + (single ? 0 : 1)),
        cls: i => {
          const r = rows[i];
          const line = first + i;
          const code = o.code?.[line];
          const now = at(v);
          return [
            i === now ? 'sel' : '', v.fn === S.fn && wb.code()?.lines.includes(line) ? 'mine' : '',
            r.kind === 'label' && !code?.values ? 'blk' : '', code?.part ? 'aside' : '', i === start && !single ? 'hl' : '',
          ].filter(Boolean).join(' ');
        },
        onClick: (i, e) => {
          pick(v, i);
          if ((e.target as Element).closest('.loc')) goSource(v);
        },
        at: at(v) >= 0 ? at(v) : start,
      });
      update(v);
      body.addEventListener('keydown', e => {
        if (onKey(e)) e.preventDefault();
      });
      body.addEventListener('click', e => {
        const t = (e.target as Element).closest<HTMLElement>('button');
        if (!t) return;
        if (t.dataset.contributor !== undefined) {
          wb.follow(v.fn, lastSnapshot()!, Number(t.dataset.contributor));
          return goIR();
        }
        if (t.dataset.row !== undefined) return pick(v, +t.dataset.row), v.list.el.focus({ preventScroll: true });
        if (t.dataset.scope) {
          wholeModule = t.dataset.scope === 'module';
          return this.render(el);
        }
        if (t.dataset.focus === 'source') return goSource(v);
        if (t.dataset.focus === 'ir' || t.dataset.focus === 'lineage') {
          const value = valueOf(o, v.first + at(v));
          if (value !== undefined && !wb.code()?.lines.includes(v.first + at(v))) wb.follow(v.fn, lastSnapshot()!, value);
          if (t.dataset.focus === 'ir') goIR();
          else wb.dock.focus('lineage');
        }
      });
      body.querySelector<HTMLInputElement>('[data-comments]')?.addEventListener('change', e => {
        comments = (e.target as HTMLInputElement).checked;
        store.set(prefix + 'comments', comments ? '1' : '0');
        v.list.redraw();
      });
      body.querySelector<HTMLSelectElement>('[data-jump]')!.onchange = e => {
        const f = (e.target as HTMLSelectElement).value;
        if (!f || !Object.hasOwn(o.index, f)) return;
        cursor = null;
        if (wb.steps(f).length) {
          other = null;
          S.fn = f;
          wb.emit('fn');
        } else {
          other = { fn: f, under: S.fn };
          this.render(el);
        }
      };
    },
  };
}
