// ir-view.ts — the IR view: a function after one step of the compile, what the step changed (Listing marks it, Compare
// shows both sides), and the value the reader follows. Stepping changes the pass and keeps the value, its place on
// screen and the keyboard. What changed comes from compare.ts: recorded identities, and text only where there are none.
import type { FnStep, IRLine, IRSnapshot } from '../adapter.ts';
import { compare, operands, usersOf } from '../compare.ts';
import type { Comparison, CompareRow, TrackStep } from '../compare.ts';
import type { View } from './dock.ts';
import type { Workbench } from './app.ts';
import { instructionChanges, instructionHtml, instructionListing, opcodeHtml } from './instruction.ts';
import type { Emphasis } from './instruction.ts';
import { esc, store } from './ui.ts';
import { empty, needProject, parseLoc } from './view-utils.ts';
import { VList } from './vlist.ts';

/** the mark of a kind of change: never colour alone */
const MARK = { same: '', changed: '~', added: '+', removed: '−' } as const;
const mark = (r: CompareRow) => MARK[r.kind] || (r.moved ? '↕' : '');
const DID: Record<TrackStep['did'], string> = { start: '', same: '', absent: '', changed: '~', moved: '↕', created: '+', replaced: '⇢', removed: '−' };
/** the tile's width from which Compare has two columns */
const WIDE = 680;

/** what the list shows: a row of the comparison (in one column or both), or unchanged rows folded into one */
type Item = { row: number; side?: 'a' | 'b' } | { from: number; to: number };

interface Shown {
  key: string;
  el: HTMLElement;
  list: VList;
  items: Item[];
  /** where rows are in `items`, by row */
  itemOf: number[];
  cmp: Comparison | null;
  before: { step: number; snap: IRSnapshot; ours: boolean } | null;
  after: { step: number; snap: IRSnapshot };
}

const stepName = (s: FnStep) => `${s.group}/${s.stage}`;

export function irView(wb: Workbench): View {
  const S = wb.S;
  const prefix = wb.cfg.namespace + 'wb.ir.';
  let onlyChanges = store.get(prefix + 'only') === '1';
  let shown: Shown | null = null;
  let open = new Set<number>(); // folds the reader opened, by first row
  const scrolls = new Map<string, number>();

  /** the snapshots to compare: the pinned one or the one before, always the earlier first */
  function sides() {
    const fn = S.fn!;
    const k = wb.stepIndex(fn);
    const { snap, at } = wb.snapshotAt(fn, k);
    const pin = S.baseline?.fn === fn ? S.baseline : null;
    const ours = !!pin && pin.runId === S.runId;
    const current = snap && { step: at, snap, ours: true };
    const onPin = !!pin && ours && pin.step === at;
    const usePin = !!pin && !!snap && !onPin && (ours || pin.snap.ir === snap.ir);
    const pair = S.boundary?.fn === fn && S.boundary.step === k ? S.boundary : null;
    const prev = wb.snapshotAt(fn, pair?.before ?? at - 1);
    let before: Shown['before'] = prev.snap && { step: prev.at, snap: prev.snap, ours: true };
    let after = current;
    if (usePin) {
      before = { step: pin.step, snap: pin.snap, ours };
      // stepping back past a pin of this compile: the pinned side is the later one
      if (ours && current && pin.step > at) [before, after] = [current, before];
    }
    return { fn, k, at, snap, pin, onPin, usePin, before, after, pair };
  }

  /** the followed value's line in one of the two snapshots */
  const lineAt = (side: { step: number; ours: boolean } | null): number | undefined =>
    side?.ours ? wb.path()?.find(p => p.step === side.step)?.line : undefined;
  const isFollowed = (v: Shown, r: CompareRow): boolean => {
    const a = lineAt(v.before);
    const b = lineAt({ ...v.after, ours: true });
    return (r.b !== undefined && r.b === b) || (r.a !== undefined && r.a === a);
  };
  /** the followed row: where the value is now, else where it was */
  const followedRow = (v: Shown): number => {
    const b = lineAt({ ...v.after, ours: true });
    const a = lineAt(v.before);
    if (b !== undefined) return v.cmp ? v.cmp.rowOfB[b] : b;
    return a !== undefined && v.cmp ? v.cmp.rowOfA[a] : -1;
  };
  const selectedItem = (v: Shown): number => {
    const r = followedRow(v);
    return r < 0 ? -1 : (v.itemOf[r] ?? -1);
  };

  function items(cmp: Comparison | null, after: IRSnapshot, compared: boolean, wide: boolean, keep: number): { items: Item[]; itemOf: number[] } {
    const items: Item[] = [];
    const itemOf: number[] = [];
    if (!cmp || !compared) {
      // one item per line of the IR. Without a comparison a row is a line.
      after.lines.forEach((_, b) => {
        itemOf[cmp ? cmp.rowOfB[b] : b] = items.length;
        items.push({ row: cmp ? cmp.rowOfB[b] : b });
      });
      return { items, itemOf };
    }
    const rows = cmp.rows;
    const show = rows.map((r, i) => !onlyChanges || r.kind !== 'same' || !!r.moved || i === keep);
    if (onlyChanges) {
      // a changed row keeps its block's label
      let label = -1;
      rows.forEach((r, i) => {
        const l = r.b !== undefined ? after.lines[r.b] : undefined;
        if (l && l.ref === undefined && l.block !== undefined) label = i;
        else if (show[i] && label >= 0) show[label] = true;
      });
    }
    for (let i = 0; i < rows.length; i++) {
      if (!show[i]) {
        let to = i;
        while (to + 1 < rows.length && !show[to + 1]) to++;
        if (to > i && !open.has(i)) {
          for (let k = i; k <= to; k++) itemOf[k] = items.length;
          items.push({ from: i, to });
          i = to;
          continue;
        }
        for (; i <= to; i++) itemOf[i] = items.push({ row: i, ...(wide ? {} : { side: 'b' }) }) - 1;
        i = to;
        continue;
      }
      const r = rows[i];
      if (!wide && r.kind === 'changed') {
        items.push({ row: i, side: 'a' });
        itemOf[i] = items.push({ row: i, side: 'b' }) - 1;
      } else itemOf[i] = items.push({ row: i, ...(wide ? {} : { side: r.kind === 'removed' ? 'a' : 'b' }) }) - 1;
    }
    return { items, itemOf };
  }

  /** what the toolkit recorded between the two sides, on the followed value or on an operand that went away */
  function reasons(v: Shown, path: TrackStep[]): string[] {
    const changes = wb.changes(S.fn);
    const steps = wb.steps(S.fn);
    const out: string[] = [];
    const from = v.before?.ours ? v.before.step : v.after.step;
    for (let i = 1; i < changes.length; i++) {
      const { step, snap } = changes[i];
      if (step <= from || step > v.after.step || path[i].did === 'absent') continue;
      const old = path[i - 1].line === undefined ? undefined : changes[i - 1].snap.lines[path[i - 1].line!];
      const now = path[i].line === undefined ? undefined : snap.lines[path[i].line!];
      const said = [...new Set([old?.id, now?.id])].flatMap(id => (id === undefined ? [] : snap.events?.[id] ?? []));
      out.push(...said.filter(e => !(old && e.startsWith('created by '))));
      // a new value whose origin is the old one: the origin is the record
      if (old && now && old.id !== now.id && path[i].did !== 'replaced') out.push(`${steps[step].stage}: made from ${old.ref}`);
      if (!old || !now) continue;
      const gone = compare(changes[i - 1].snap, snap).renamed;
      for (const ref of operands(old)) {
        if (gone.has(ref)) continue;
        const id = changes[i - 1].snap.lines.find(l => l.ref === ref)?.id;
        for (const e of (id !== undefined && snap.events?.[id]) || []) out.push(`${ref} · ${e}`);
      }
    }
    return [...new Set(out)];
  }

  const button = (focus: string, label: string, title: string, o: { off?: boolean; on?: boolean; data?: string } = {}) =>
    `<button class="btn sm${o.on ? ' on' : ''}" data-focus="${focus}" ${o.data ?? `data-${focus}`} ${o.off ? 'disabled' : ''} ${o.on === undefined ? '' : `aria-pressed="${o.on}"`} title="${esc(title)}">${label}</button>`;

  function inspector(v: Shown, host: HTMLElement): void {
    const fn = S.fn!;
    const path = wb.path();
    const follow = S.follow;
    const key = (k: string, what: string) => `<kbd>${k}</kbd> ${what}`;
    if (!path || !follow) {
      host.innerHTML = `<p class="dim">Pick a value to follow it through the passes.</p><p class="ir-keys dim">${[key('↑ ↓', 'select'), key('n', 'next changed row'), key('[ ]', 'step'), key('{ }', "step that changed the value"), key('c', 'compare'), key('u', 'only changes'), key('p', 'pin'), key('Enter', 'lineage')].join('<i></i>')}</p>`;
      return;
    }
    const changes = wb.changes(fn);
    const steps = wb.steps(fn);
    const here = path.findIndex(p => p.step === v.after.step);
    const chips = path.flatMap((p, i) => {
      if (p.did === 'absent' || (p.did === 'same' && i !== here)) return [];
      const line = p.line === undefined ? undefined : changes[i].snap.lines[p.line];
      const s = steps[p.step];
      const what = line ? opcodeHtml(line.text) : 'removed';
      return [`<button class="ir-chip${i === here ? ' on' : ''}${line ? '' : ' gone'}" data-focus="chip-${p.step}" data-goto="${p.step}" ${i === here ? 'aria-current="step"' : ''} title="${esc(`${p.step} ${stepName(s)}${line ? `: ${line.text.trim()}` : ': no longer in the function'}`)}"><small>${DID[p.did] ? `<b>${DID[p.did]}</b> ` : ''}${esc(s.stage)}</small>${what}</button>`];
    });
    const a = lineAt(v.before);
    const b = lineAt({ ...v.after, ours: true });
    const A = a === undefined ? undefined : v.before!.snap.lines[a];
    const B = b === undefined ? undefined : v.after.snap.lines[b];
    const cmp = v.cmp;
    const row = cmp && b !== undefined ? cmp.rows[cmp.rowOfB[b]] : undefined;
    const pair = row && row.a === a;
    const same = A && B && pair && row.kind === 'same';
    const diff = A && B && cmp ? instructionChanges(A.text, B.text, cmp.renamed) : null;
    const why = same && !row.moved ? [] : reasons(v, path);
    const occurrence = S.boundary?.fn === fn ? S.boundary.occurrence : steps[wb.stepIndex(fn)]?.occurrence;
    const decisions = occurrence
      ? S.outputs.get(S.target)?.experiment?.decisions?.filter(d => d.fn === fn && d.occurrence === occurrence
        && d.values?.some(id => (v.before?.ours && id === A?.id) || id === B?.id))
      : undefined;
    const line = B ?? A;
    const snap = B ? v.after.snap : v.before?.snap;
    const what = !line ? '<span class="dim">This value is not in the function here.</span>'
      : same ? `${instructionHtml(B!.text)} <span class="dim">${row.moved ? 'moved' : 'unchanged'}${row.renumbered ? ', only renumbered' : ''}</span>`
        : A && B ? `${instructionHtml(A.text, diff!.a)} <i class="to">→</i> ${instructionHtml(B.text, diff!.b)}`
          : B ? `<b class="m-added">+</b> ${instructionHtml(B.text)}` : `<b class="m-removed">−</b> <s>${instructionHtml(A!.text)}</s>`;
    const recorded = v.before?.ours && !cmp?.recorded ? 'No identities in this trace: matched by text.' : 'No event recorded on this value.';
    const values = (label: string, lines: { ref: string; text?: string; at?: number }[]) =>
      `<span class="ir-links"><small>${label}</small>${lines.slice(0, 12).map(x => `<button class="nid" data-focus="v-${label}-${esc(x.ref)}-${x.at ?? ''}" ${x.at === undefined ? 'disabled' : `data-line="${x.at}"`} title="${esc(x.text?.trim() ?? 'a parameter')}">${esc(x.ref)}${x.text ? ` ${opcodeHtml(x.text)}` : ''}</button>`).join('')}${lines.length > 12 ? `<span class="dim">${lines.length - 12} more</span>` : ''}${lines.length ? '' : '<span class="dim">none</span>'}</span>`;
    let links = '';
    if (line && snap) {
      const inputs = operands(line).map(ref => {
        const at = snap.lines.findIndex(l => l.ref === ref);
        return at < 0 ? { ref } : { ref, text: snap.lines[at].text, at };
      });
      const uses = line.ref ? usersOf(snap, line.ref).map(at => {
        const u = snap.lines[at];
        return { ref: u.ref!.startsWith('%') ? u.ref! : '', text: u.text, at };
      }) : [];
      const loc = parseLoc(line.loc ?? '');
      const o = S.outputs.get(S.target);
      const symbol = o && Object.hasOwn(o.index, fn) ? o.symbols?.[o.index[fn]]?.name ?? fn : null;
      const code = wb.code();
      links = values('from', inputs) + values('used by', uses) +
        `<span class="ir-links"><small>go to</small>${loc ? button('source', `${esc(loc.file.replace(/^.*\//, ''))}:${loc.line}`, 'The source line this came from (s)') : ''}${button('lineage', 'Lineage', 'Where the value came from (Enter). Escape returns here.')}${symbol ? button('output', `${esc(S.target)} ${code ? `${code.lines.length} line${code.lines.length === 1 ? '' : 's'}` : esc(symbol)}`, code ? `The lines of ${symbol} recorded for this value, in Output (o)` : `The whole function in Output (o). ${S.target} does not record which value a line is for.`) : ''}</span>`;
    }
    host.innerHTML = `<div class="ir-path" role="group" aria-label="The followed value, by step">${chips.join('<i>→</i>')}${button('unfollow', '×', 'Stop following this value')}</div>
      <p class="ir-what">${what}</p>
      ${decisions?.map(d => `<p class="ir-why"><b>${esc(d.outcome)}</b> · ${esc(d.reason)}</p>`).join('') ?? ''}
      ${line?.help ? `<p class="ir-why">${esc(line.help)}</p>` : ''}
      <p class="ir-why">${why.length ? why.map(w => `<span>${esc(w)}</span>`).join('') : same || !line || (A && B && !row) ? '' : `<span class="dim">${recorded}</span>`}</p>
      <div class="ir-linkrow">${links}</div>`;
    const on = host.querySelector<HTMLElement>('.ir-chip.on');
    const bar = host.querySelector<HTMLElement>('.ir-path')!;
    if (on) bar.scrollLeft = on.offsetLeft - bar.clientWidth / 3;
  }

  const followItem = (v: Shown, i: number, side?: 'a' | 'b'): void => {
    const item = v.items[i];
    if (!item || !('row' in item)) return;
    if (!v.cmp) return wb.follow(S.fn!, v.after.snap, item.row);
    const r = v.cmp.rows[item.row];
    const useA = r.b === undefined || (side === 'a' && r.a !== undefined);
    if (!useA) wb.follow(S.fn!, v.after.snap, r.b!);
    else if (v.before!.ours) wb.follow(S.fn!, v.before!.snap, r.a!);
  };
  const lineOfItem = (v: Shown, item: Item): IRLine | undefined => {
    if (!('row' in item)) return undefined;
    if (!v.cmp) return v.after.snap.lines[item.row];
    const r = v.cmp.rows[item.row];
    return r.b === undefined ? v.before!.snap.lines[r.a!] : v.after.snap.lines[r.b];
  };

  /** act on a key; false: not ours */
  function onKey(e: KeyboardEvent, head: HTMLElement): boolean {
    const v = shown;
    if (!v || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest('select, input')) return false;
    const inList = (e.target as Element).closest('.vl');
    const press = (name: string) => {
      const b = head.querySelector<HTMLButtonElement>(`[data-focus="${name}"]`);
      b?.click();
      return true;
    };
    const move = (to: number, dir: 1 | -1, want: (i: number) => boolean) => {
      for (let i = to; i >= 0 && i < v.items.length; i += dir)
        if (want(i)) {
          followItem(v, i, (v.items[i] as { side?: 'a' | 'b' }).side);
          return;
        }
    };
    const at = selectedItem(v);
    const value = (i: number) => !!lineOfItem(v, v.items[i])?.ref;
    const changed = (i: number) => {
      const item = v.items[i];
      const r = 'row' in item ? v.cmp?.rows[item.row] : undefined;
      return !!r && mark(r) !== '' && value(i) && !(item as { side?: string }).side?.startsWith(r.kind === 'changed' ? 'a' : '-');
    };
    // with nothing selected, start from what is in view
    const top = Math.floor(v.list.el.scrollTop / v.list.h);
    const page = v.list.page;
    if (inList && !e.shiftKey) {
      const last = v.items.length - 1;
      if (e.key === 'ArrowDown') return move(at < 0 ? top : at + 1, 1, value), true;
      if (e.key === 'ArrowUp') return move(at < 0 ? top : at - 1, -1, value), true;
      if (e.key === 'PageDown') return move(Math.min(last, (at < 0 ? top : at) + page), at + page > last ? -1 : 1, value), true;
      if (e.key === 'PageUp') return move(Math.max(0, (at < 0 ? top : at) - page), at - page < 0 ? 1 : -1, value), true;
      if (e.key === 'Home') return move(0, 1, value), true;
      if (e.key === 'End') return move(last, -1, value), true;
      if (e.key === 'Enter' && S.follow) return wb.dock.focus('lineage'), true;
    }
    switch (e.key) {
      case 'n': return move(at < 0 ? top : at + 1, 1, changed), true;
      case 'N': return move(at < 0 ? top : at - 1, -1, changed), true;
      case '[': return press('prev');
      case ']': return press('next');
      case '{': case '}': {
        const now = wb.stepIndex(S.fn);
        const did = (wb.path() ?? []).filter(p => p.did !== 'same' && p.did !== 'absent').map(p => p.step);
        const to = e.key === '}' ? did.find(s => s > now) : did.reverse().find(s => s < now);
        if (to !== undefined) wb.goTo(S.fn!, to);
        return true;
      }
      case 'c': return press(S.diff ? 'mode-ir' : 'mode-diff');
      case 'u': return S.diff ? press('only') : true;
      case 'p': return press('pin');
      case 's': return S.follow ? (wb.open('source'), wb.emit('source'), wb.dock.focus('source'), true) : false;
      case 'o': return wb.dock.focus('output'), true;
    }
    return false;
  }

  return {
    title: 'IR',
    on: ['compile', 'output', 'fn', 'step', 'select', 'loc', 'diff'],
    count: () => {
      const k = wb.stepIndex(S.fn);
      return k >= 0 ? `${k}/${wb.steps(S.fn).length - 1}` : '';
    },
    render(el) {
      if (!needProject(wb, el)) return;
      const sum = S.summary;
      if (!sum?.ok && S.baseline) {
        const { fn, snap, label } = S.baseline;
        const print = instructionListing(snap.lines.map(l => l.text));
        el.innerHTML = `<div class="tabbody col"><div class="toolbar"><b>${esc(fn)}</b> · ${esc(label)} <span class="ir-pin">pinned</span></div><div class="vlhost"></div></div>`;
        new VList(el.querySelector('.vlhost')!, { count: snap.lines.length, line: i => print(snap.lines[i].text) });
        return;
      }
      if (!sum) return empty(el, 'Compile to see the IR of the traced functions after every pass.');
      if (!sum.ok) return empty(el, 'The compile failed: see Source and Console.');
      const fn = S.fn;
      const steps = wb.steps(fn);
      if (!fn || !steps.length)
        return empty(el, `No traced function in this compile. Settings names them (${esc(S.project!.spec.compile.trace.join(' ') || 'none')}); the program has ${sum.functions.length} functions, e.g. ${sum.functions.slice(0, 8).map(f => `<code>${esc(f.name)}</code>`).join(', ')}.`);
      const { k, at, snap, pin, onPin, usePin, before, after, pair } = sides();
      const compared = S.diff && !!before && !!after;
      const wide = el.clientWidth >= WIDE;
      const key = JSON.stringify([fn, k, at, compared, wide, onlyChanges, [...open], usePin, onPin, pin?.label, pair?.label, steps.length, S.came?.step]);
      const folded = (v: Shown) => {
        const i = selectedItem(v);
        return i >= 0 && !('row' in v.items[i]);
      };
      const update = (v: Shown) => {
        v.list.redraw();
        inspector(v, el.querySelector('.ir-inspect')!);
        const i = selectedItem(v);
        if (i >= 0) v.list.scrollTo(i);
      };
      // the same listing with another selection: keep the list, its scroll position and its focus
      if (shown && shown.key === key && shown.after.snap === after?.snap && shown.before?.snap === before?.snap && el.contains(shown.el) && !folded(shown)) {
        const held = document.activeElement?.closest<HTMLElement>('.ir-inspect [data-focus]')?.dataset.focus;
        update(shown);
        if (held) (el.querySelector<HTMLElement>(`.ir-inspect [data-focus="${CSS.escape(held)}"]`) ?? shown.list.el).focus({ preventScroll: true });
        return;
      }

      const changedIdx = steps.map((s, i) => (s.ir ? i : -1)).filter(i => i >= 0);
      const prevChanged = [...changedIdx].reverse().find(i => i < k);
      const nextChanged = changedIdx.find(i => i > k);
      const cmp = before && after ? compare(before.snap, after.snap, before.ours) : null;
      const step = steps[k];
      const option = (s: FnStep, i: number) => `${i} ${stepName(s)}${s.ir ? '' : s.removed ? ' (removed)' : ' (no change)'}`;
      const named = (side: { step: number; ours: boolean }) => (pair && side === after && side.ours ? pair.label : side.ours ? `${side.step} ${stepName(steps[side.step])}` : pin!.label);
      const pinMark = (side: unknown) => (usePin && side === (before!.snap === pin!.snap ? before : after) ? '<span class="ir-pin">pinned</span>' : '');
      const n = cmp?.counts;
      const tally = n ? [['changed', '~', n.changed], ['added', '+', n.added], ['removed', '−', n.removed], ['moved', '↕', n.moved]].filter(x => x[2]).map(([what, m, count]) => `<span class="m-${what}" title="${count} ${what}">${m}${count}</span>`).join(' ') || '<span>no changes</span>' : '';
      const settings = (spec = S.compiled) => (spec ? (wb.cfg.settings ?? (s => [`optimizer ${s.optimize === false ? 'off' : 'on'}`]))(spec) : []);
      const were = usePin && !before!.ours ? pin!.settings : [];
      const came = S.came?.fn === fn && S.came.step < steps.length && S.came.step !== k ? S.came.step : undefined;
      const head = `<div class="toolbar"><select data-fnpick data-focus="fn" aria-label="Function" title="The traced functions (Settings names them)">${Object.keys(sum.trace.functions).map(f => `<option ${f === fn ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select>
        <span class="ir-steps">${button('prev', '◀', 'The previous step that changed the function ([)', { off: prevChanged === undefined })}<select data-steppick data-focus="step" aria-label="Step">${steps.map((s, i) => `<option value="${i}" ${i === k ? 'selected' : ''}>${esc(option(s, i))}</option>`).join('')}</select>${button('next', '▶', 'The next step that changed the function (])', { off: nextChanged === undefined })}</span>
        <div class="seg sm"><button class="${S.diff ? '' : 'on'}" aria-pressed="${!S.diff}" data-focus="mode-ir" data-mode="ir" title="The IR after this step, with the changed rows marked (c)">Listing</button><button class="${S.diff ? 'on' : ''}" aria-pressed="${S.diff}" data-focus="mode-diff" data-mode="diff" title="Before and after, side by side (c)">Compare</button></div>
        ${compared ? button('only', 'Only changes', 'Fold the rows that did not change (u)', { on: onlyChanges }) : ''}
        ${button('pin', onPin || usePin ? 'Unpin' : 'Pin', 'Compare with this step until you unpin it, also after an edit and a recompile (p)', { off: !snap, on: onPin || usePin })}</div>
        <div class="ir-note">${before && after ? `<span class="ir-side">${esc(named(before))}${pinMark(before)}</span><i>→</i><b class="ir-side">${esc(named(after))}${pinMark(after)}</b><span class="ir-tally">${tally}</span><span class="dim">${snap!.lines.length} lines, ${snap!.blocks.length} block${snap!.blocks.length === 1 ? '' : 's'}</span>` : `<b class="ir-side">${after ? esc(named(after)) : esc(option(step, k))}</b><span class="dim">${onPin ? 'pinned: step to another pass to compare' : after ? 'the first snapshot' : ''}</span>`}
          ${!pair && at !== k && snap ? `<span class="dim">${esc(stepName(step))} changed nothing</span>` : ''}${cmp && !cmp.recorded ? '<span class="dim" title="The two snapshots share no recorded identities, so a renumbered value looks like a change">matched by text</span>' : ''}
          <span class="sp"></span>${came === undefined ? '' : button('came', `${came > k ? '' : '↩ '}${came}${came > k ? ' ↪' : ''}`, `You stepped ${came > k ? 'back' : 'forward'} from ${came} ${stepName(steps[came])}. Return to it.`)}<span class="dim">${were.length && were.join() !== settings().join() ? `${esc(were.join(' · '))} → ` : ''}${esc(settings().join(' · '))}</span></div>`;

      const wire = (): HTMLElement => {
        const body = el.querySelector<HTMLElement>('.tabbody')!;
        el.querySelector<HTMLSelectElement>('[data-fnpick]')!.onchange = e => {
          S.fn = (e.target as HTMLSelectElement).value;
          S.came = null;
          wb.emit('fn');
        };
        el.querySelector<HTMLSelectElement>('[data-steppick]')!.onchange = e => wb.goTo(fn, +(e.target as HTMLSelectElement).value);
        body.addEventListener('click', e => {
          const t = (e.target as Element).closest<HTMLElement>('button');
          if (!t || (t as HTMLButtonElement).disabled) return;
          const d = t.dataset;
          if (d.goto !== undefined) return wb.goTo(fn, +d.goto);
          if (d.line !== undefined) {
            const v = shown!;
            const there = lineAt({ ...v.after, ours: true }) !== undefined;
            return wb.follow(fn, there ? v.after.snap : v.before!.snap, +d.line);
          }
          switch (d.focus) {
            case 'prev': return wb.goTo(fn, prevChanged!);
            case 'next': return wb.goTo(fn, nextChanged!);
            case 'came': return wb.goTo(fn, came!);
            case 'source':
              if (S.loc) S.file = S.loc.file;
              wb.open('source');
              wb.emit('source', 'loc');
              return wb.dock.focus('source');
            case 'lineage': return wb.dock.focus('lineage');
            case 'output': return wb.dock.focus('output');
            case 'unfollow':
              S.follow = null;
              return wb.emit('step');
            case 'pin':
              if (onPin || usePin) S.baseline = null;
              else wb.pin(fn, snap!, at, pair?.label ?? stepName(steps[at]));
              return wb.emit('diff');
            case 'only':
              onlyChanges = !onlyChanges;
              open = new Set();
              store.set(prefix + 'only', onlyChanges ? '1' : '0');
              return wb.emit('diff');
            case 'mode-ir': case 'mode-diff':
              S.diff = d.focus === 'mode-diff';
              return wb.emit('diff');
          }
        });
        body.addEventListener('keydown', e => {
          if (onKey(e, body)) e.preventDefault();
        });
        return body;
      };

      if (!after || !snap) {
        shown = null;
        el.innerHTML = `<div class="tabbody col irview">${head}<p class="empty padded">${step?.removed ? `${esc(fn)} was removed at this step (inlined everywhere it was called, then dead).` : 'No IR at this step.'}</p></div>`;
        wire();
        return;
      }

      // where the followed row is on screen now, so it can stay there
      const old = shown && el.contains(shown.el) ? shown : null;
      const oldItem = old ? selectedItem(old) : -1;
      const y = old && oldItem >= 0 ? oldItem * old.list.h - old.list.el.scrollTop : undefined;
      const oldTop = old?.list.el.scrollTop;
      if (shown?.key.split(',')[0] !== key.split(',')[0] || old?.after.snap !== after.snap) open = new Set();

      const v: Shown = { key, el: el, list: null!, items: [], itemOf: [], cmp, before, after };
      Object.assign(v, items(cmp, after.snap, compared, wide, cmp ? followedRow(v) : -1));
      const left = instructionListing(before?.snap.lines.map(l => l.text) ?? []);
      const right = instructionListing(after.snap.lines.map(l => l.text));
      const refAt = (side: typeof before | typeof after | null) => {
        const i = side ? lineAt(side) : undefined;
        const ref = i === undefined ? undefined : side!.snap.lines[i].ref;
        return ref?.startsWith('%') ? ref : undefined;
      };
      const locKey = (l?: IRLine) => {
        const p = l?.loc ? parseLoc(l.loc) : null;
        return !!p && S.loc?.file === p.file && S.loc.line === p.line;
      };
      const isLabel = (l: IRLine) => l.block !== undefined && l.ref === undefined;
      el.innerHTML = `<div class="tabbody col irview${compared ? ' comparing' : ''}">${head}<div class="vlhost"></div><div class="ir-inspect"></div></div>`;
      const body = wire();
      shown = { ...v, el: body };
      const cur = shown;

      const text = (item: Item): string => {
        if (!('row' in item)) return `<span class="ir-fold">⋯ ${item.to - item.from + 1} unchanged</span>`;
        if (!cmp) return right(after.snap.lines[item.row].text, { ref: refAt(after) }) + where(after.snap.lines[item.row]);
        const r = cmp.rows[item.row];
        const A = r.a === undefined ? undefined : before!.snap.lines[r.a];
        const B = r.b === undefined ? undefined : after.snap.lines[r.b];
        const d: { a: Emphasis; b: Emphasis } = r.kind === 'changed' ? instructionChanges(A!.text, B!.text, cmp.renamed) : { a: {}, b: {} };
        const htmlA = () => (A ? left(A.text, { ...d.a, ref: refAt(before) }) : '');
        const htmlB = () => (B ? right(B.text, { ...d.b, ref: refAt(after) }) : '');
        if (!compared) return htmlB() + where(B!);
        if (item.side === 'a') return htmlA();
        if (item.side === 'b') return htmlB() + where(B!);
        const m = mark(r);
        return `<span class="cmp-a" title="${esc(A?.text.trim() ?? '')}">${htmlA()}</span><span class="cmp-m">${m || ' '}</span><span class="cmp-b" title="${esc(B?.text.trim() ?? '')}">${htmlB()}</span>`;
      };
      const where = (l: IRLine) => {
        const p = l.loc ? parseLoc(l.loc) : null;
        return p ? `<span class="loc" title="${esc(l.loc!)}">${esc(p.file.replace(/^.*\//, ''))}:${p.line}</span>` : '';
      };
      const firstChange = compared ? cur.items.findIndex(i => 'row' in i && mark(cmp!.rows[i.row]) !== '') : -1;
      const sel = selectedItem(cur);
      const scrollKey = `${fn} ${at} ${compared}`;
      const onLoc = cur.items.findIndex(i => locKey(lineOfItem(cur, i)));
      const top = sel >= 0 && y !== undefined ? Math.max(0, sel * 16 - y)
        : !old && scrolls.has(scrollKey) ? scrolls.get(scrollKey)
          : old && !compared && sel < 0 ? oldTop : undefined;
      cur.list = new VList(el.querySelector('.vlhost')!, {
        count: cur.items.length,
        label: `${fn} after ${stepName(steps[at])}`,
        selected: () => selectedItem(cur),
        line: i => text(cur.items[i]),
        ...(compared && wide ? {} : {
          gutter: (i: number) => {
            const item = cur.items[i];
            if (!('row' in item) || !cmp) return ' ';
            const r = cmp.rows[item.row];
            return (compared && r.kind === 'changed' ? (item.side === 'a' ? '−' : '+') : mark(r)) || ' ';
          },
        }),
        cls: i => {
          const item = cur.items[i];
          if (!('row' in item)) return 'fold';
          const l = lineOfItem(cur, item)!;
          const r = cmp?.rows[item.row];
          const b = lineAt(after);
          const followed = cmp ? isFollowed(cur, r!) : item.row === b;
          // the values the followed one is made from, and those that use it
          const ref = refAt(after);
          const f = b === undefined ? undefined : after.snap.lines[b];
          const near = !followed && f && l.ref && (!r || r.b !== undefined) && (operands(f).includes(l.ref) || (ref && operands(l).includes(ref)));
          return [followed ? 'sel' : '', near ? 'near' : '', !followed && locKey(l) ? 'hl' : '', isLabel(l) ? 'blk' : '', r && mark(r) ? `d-${r.kind === 'same' ? 'moved' : r.kind}` : '', item.side ? `side-${item.side}` : ''].filter(Boolean).join(' ');
        },
        ...(top !== undefined ? { top } : { at: sel >= 0 ? sel : firstChange >= 0 ? firstChange : onLoc >= 0 ? onLoc : undefined }),
        onClick: (i, e) => {
          const item = cur.items[i];
          if (!('row' in item)) {
            open.add(item.from);
            return wb.emit('diff');
          }
          const t = e.target as Element;
          followItem(cur, i, t.closest('.cmp-a') ? 'a' : item.side);
          if (t.closest('.loc')) el.querySelector<HTMLElement>('[data-focus=source]')?.click();
        },
      });
      cur.list.el.addEventListener('scroll', () => scrolls.set(scrollKey, cur.list.el.scrollTop));
      update(cur);
      // a tile that became wide or narrow gets the other form of the comparison
      if (compared) {
        const seen = new ResizeObserver(() => {
          if (!body.isConnected) seen.disconnect();
          else if (el.clientWidth && el.clientWidth >= WIDE !== wide) {
            seen.disconnect();
            wb.emit('diff');
          }
        });
        seen.observe(body);
      }
    },
  };
}
