// views.ts — the workbench's views (adapted from IR Workbench's site-src/views.js to the trace model). A view is
// { title, on: [events], count?, render(el) }; it reads the shared state (app.ts) and changes it only through the
// Workbench's methods. Projects (IRWB's preset list), Files, Editor, Settings, Source, Passes (the compile's
// stages, and the traced function's steps), IR (a step's IR, or its diff to the step before), CFG, Lineage (the
// toolkit's provenance), Output (Wasm text, assembly), Run (the front end's runners), Console, About.

import type { FnStep, IRSnapshot, Stage } from '../adapter.ts';
import { diffLines, diffStats } from '../diff.ts';
import type { View } from './dock.ts';
import { highlight, langOf, md } from './md.ts';
import type { Lang } from './md.ts';
import { Terminal } from './terminal.ts';
import { bytes, esc, guarded, ms, toast } from './ui.ts';
import { VList } from './vlist.ts';
import type { RunSession, Workbench } from './app.ts';

const empty = (el: HTMLElement, text: string): void => {
  el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="doc"><p class="empty">${text}</p></div></div></div>`;
};
const needProject = (wb: Workbench, el: HTMLElement): boolean => {
  if (wb.S.project) return true;
  empty(el, 'Open a project from the header or the Projects view.');
  return false;
};
/** `path:line:col` → its parts (paths as the compile saw them: absolute, with '/' first) */
export function parseLoc(loc: string): { file: string; line: number; col: number } | null {
  const m = /^(.*):(\d+):(\d+)$/.exec(loc);
  return m ? { file: m[1].replace(/^\//, ''), line: +m[2], col: +m[3] } : null;
}
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function makeViews(wb: Workbench): Record<string, View> {
  const S = wb.S;
  const V: Record<string, View> = {};

  // ---------- Projects ----------
  let filter = '';
  let form: 'new' | 'dup' | null = null;
  V.projects = {
    title: 'Projects',
    on: ['projects', 'project'],
    count: () => S.info.length || '',
    render(el) {
      const cur = S.project;
      const q = filter.toLowerCase();
      const list = S.info.filter(x => !q || `${x.title} ${x.about} ${x.id} ${x.group}`.toLowerCase().includes(q));
      const groups = new Map<string, typeof list>();
      for (const x of list) {
        const g = x.mine ? 'Yours' : x.group;
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g)!.push(x);
      }
      const info = cur ? S.info.find(x => x.id === cur.id) : undefined;
      el.innerHTML = `<div class="tabbody col"><div class="toolbar"><input class="filter" placeholder="Filter ${S.info.length} projects" value="${esc(filter)}" data-pfilter><span class="sp"></span><button class="btn sm" data-new>New</button><button class="btn sm" data-dup title="Copy the open project, with your edits, into a project of your own">Duplicate</button></div>
        ${form ? `<div class="block saveform"><header><h2>${form === 'dup' ? 'Duplicate the open project' : 'New project'}</h2><span class="sub">kept in this browser</span></header><label>id <input class="filter" name="pid" placeholder="my-program" value="${esc(form === 'dup' && cur ? `${cur.id}-mine` : '')}"></label><label>title <input class="filter" name="ptitle" placeholder="My program"></label><div class="row"><button class="btn primary sm" data-make>Create</button><button class="btn sm" data-cancel>Cancel</button></div></div>` : ''}
        <div class="scroll presetlist">${[...groups].map(([g, xs]) => `<div class="grp">${esc(g)} <span class="dim">${xs.length}</span></div>` + xs.map(x => `<button class="pitem${cur?.id === x.id ? ' on' : ''}" data-project="${esc(x.id)}"><b>${esc(x.title)}</b><small>${esc(x.about)}</small>${x.mine ? '<em>yours</em>' : x.edited ? '<em>edited here</em>' : ''}</button>`).join('')).join('') || '<p class="empty padded">Nothing matches.</p>'}
        ${cur ? `<div class="block"><header><h2>${esc(cur.spec.title)}</h2><span class="sub">${esc(cur.id)}</span></header><p>${esc(cur.spec.about)}</p>${cur.spec.licence ? `<p class="note">Licences: ${esc(cur.spec.licence)}</p>` : ''}<p class="note">${cur.files.size} files · ${cur.spec.compile.sources.length} translation units · runs as <b>${esc(cur.spec.run.kind)}</b></p>${info?.mine ? '<p class="note">Your project, kept in this browser. <button class="link bad" data-reset>Delete it</button></p>' : info?.edited ? '<p class="note">A built-in project with your edits, kept in this browser. <button class="link" data-reset>Reset</button> brings the original back.</p>' : '<p class="note">A built-in project. Edits are kept in this browser; Reset brings the original back.</p>'}</div>` : ''}</div></div>`;
      const f = el.querySelector<HTMLInputElement>('[data-pfilter]')!;
      f.oninput = () => {
        filter = f.value;
        const pos = f.selectionStart ?? filter.length;
        V.projects.render(el);
        const g = el.querySelector<HTMLInputElement>('[data-pfilter]')!;
        g.focus();
        g.setSelectionRange(pos, pos);
      };
      el.onclick = guarded(async (e: MouseEvent) => {
        const t = e.target as Element;
        const b = t.closest<HTMLElement>('[data-project]');
        if (b) return wb.openProject(b.dataset.project!);
        if (t.closest('[data-new]')) form = form === 'new' ? null : 'new';
        else if (t.closest('[data-dup]')) form = form === 'dup' ? null : 'dup';
        else if (t.closest('[data-cancel]')) form = null;
        else if (t.closest('[data-make]')) {
          const id = el.querySelector<HTMLInputElement>('[name=pid]')!.value.trim();
          const title = el.querySelector<HTMLInputElement>('[name=ptitle]')!.value.trim();
          await wb.cfg.projects.create(id, { title: title || undefined, from: form === 'dup' ? cur?.id : undefined });
          form = null;
          toast(`Created ${id}`);
          return wb.openProject(id);
        } else if (t.closest('[data-reset]') && cur) {
          const mine = info?.mine;
          await wb.cfg.projects.reset(cur.id);
          toast(mine ? `Deleted ${cur.id}` : 'Back to the original files');
          return wb.openProject(mine ? wb.cfg.initial : cur.id, { quiet: true, layout: false });
        } else return;
        V.projects.render(el);
      });
    },
  };

  // ---------- Files ----------
  let newFile: string | null = null;
  V.files = {
    title: 'Files',
    on: ['files', 'project', 'compile'],
    count: () => S.project?.files.size ?? '',
    render(el) {
      if (!needProject(wb, el)) return;
      const p = S.project!;
      const units = new Set(p.spec.compile.sources);
      const read = new Set(S.summary?.files ?? []);
      const lib = [...read].filter(f => !p.files.has(f)).sort();
      const row = (path: string, own: boolean) => {
        const text = own ? p.read(path) ?? '' : '';
        return `<div class="fileitem${S.file === path ? ' on' : ''}"><button class="pitem" data-open="${esc(path)}"><b class="mono">${esc(path)}</b><small>${own ? `${units.has(path) ? 'translation unit · ' : ''}${bytes(text.length)}${p.edited(path) ? ' · <span class="bad">edited here</span>' : ''}` : 'read by the compile'}</small></button>${own ? `<button class="btn sm" data-edit="${esc(path)}" title="Edit">Edit</button>` : ''}</div>`;
      };
      el.innerHTML = `<div class="tabbody col"><div class="toolbar"><b>${esc(p.spec.title)}</b><span class="dim">${p.files.size} files</span><span class="sp"></span><button class="btn sm" data-newfile>New file</button></div>
        ${newFile !== null ? `<div class="block saveform"><label>path <input class="filter" name="fpath" placeholder="main.c, include/util.h" value="${esc(newFile)}"></label><div class="row"><button class="btn primary sm" data-makefile>Create</button><button class="btn sm" data-cancelfile>Cancel</button></div></div>` : ''}
        <div class="scroll">${p.paths().map(f => row(f, true)).join('')}${lib.length ? `<div class="grp">read by the compile <span class="dim">${lib.length}</span></div>${lib.map(f => row(f, false)).join('')}` : ''}</div></div>`;
      el.onclick = guarded(async (e: MouseEvent) => {
        const t = e.target as Element;
        const o = t.closest<HTMLElement>('[data-open]');
        if (o) {
          S.file = o.dataset.open!;
          wb.open('source');
          wb.emit('source', 'files');
          return;
        }
        const ed = t.closest<HTMLElement>('[data-edit]');
        if (ed) {
          S.edit = ed.dataset.edit!;
          wb.open('editor');
          wb.emit('editor');
          return;
        }
        if (t.closest('[data-newfile]')) newFile = newFile === null ? '' : null;
        else if (t.closest('[data-cancelfile]')) newFile = null;
        else if (t.closest('[data-makefile]')) {
          const path = el.querySelector<HTMLInputElement>('[name=fpath]')!.value.trim();
          await p.write(path, path.endsWith('.c') ? '#include <stdio.h>\n\nint main(void) {\n  return 0;\n}\n' : '');
          newFile = null;
          S.edit = path;
          S.rev.edit();
          wb.open('editor');
          wb.emit('files', 'editor');
          return;
        } else return;
        V.files.render(el);
      });
    },
  };

  // ---------- Editor ----------
  V.editor = {
    title: 'Editor',
    on: ['editor', 'project'],
    count: () => (S.edit ? S.edit.replace(/^.*\//, '') : ''),
    render(el) {
      if (!needProject(wb, el)) return;
      const p = S.project!;
      const path = S.edit;
      if (!path || !p.files.has(path)) return empty(el, 'Pick a file in the Files view (Edit).');
      const text = p.read(path)!;
      const big = text.length > 200_000;
      const lang = langOf(path);
      const lines = (t: string) => t.split('\n').map(l => `<div>${highlight(l, lang) || ' '}</div>`).join('');
      const gut = (t: string) => t.split('\n').map((_, i) => `<div>${i + 1}</div>`).join('');
      el.innerHTML = `<div class="tabbody col"><div class="toolbar"><span class="lbl mono">${esc(path)}</span><span class="dim">${bytes(text.length)}${p.edited(path) ? ' · edited here' : ''}</span><span class="sp"></span><button class="btn sm" data-revert ${p.edited(path) ? '' : 'disabled'} title="The file as the project has it">Revert file</button><button class="btn sm bad" data-del>Delete</button></div>
        ${big ? `<textarea class="bigedit" spellcheck="false" autocapitalize="off" autocomplete="off">${esc(text)}</textarea>` : `<div class="ed"><div class="egutter"><div class="gutter-in">${gut(text)}</div></div><div class="code"><pre>${lines(text)}</pre><textarea spellcheck="false" autocapitalize="off" autocomplete="off">${esc(text)}</textarea></div></div>`}
        <div class="ed-foot"><span>${big ? 'a large file: plain text, no highlighting · ' : ''}saved in this browser as you type; Compile (Ctrl+Enter) uses it</span></div></div>`;
      const ta = el.querySelector<HTMLTextAreaElement>('textarea')!;
      const pre = el.querySelector<HTMLElement>('.code pre');
      const g = el.querySelector<HTMLElement>('.gutter-in');
      ta.addEventListener('scroll', () => {
        if (pre) pre.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`;
        if (g) g.style.transform = `translateY(${-ta.scrollTop}px)`;
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      ta.addEventListener('input', () => {
        if (pre) pre.innerHTML = lines(ta.value);
        if (g) g.innerHTML = gut(ta.value);
        // the in-memory file and the inputs' revision change at once, so a compile or Run right after typing uses the
        // text as typed (PR #21 review); only saving to the browser's storage waits for a pause in typing
        p.files.set(path, ta.value);
        S.rev.edit();
        clearTimeout(timer);
        timer = setTimeout(
          guarded(async () => {
            await p.write(path, ta.value);
            el.querySelector('.ed-foot')!.innerHTML = '<b>saved</b> <span>in this browser; Compile (Ctrl+Enter) uses it</span>';
            wb.emit('files');
            wb.dock.refreshStrips();
          }),
          500,
        );
      });
      ta.addEventListener('keydown', e => {
        if (e.key === 'Tab') {
          e.preventDefault();
          ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end');
          ta.dispatchEvent(new Event('input'));
        }
      });
      el.querySelector('.toolbar')!.addEventListener(
        'click',
        guarded(async (e: Event) => {
          const t = e.target as Element;
          if (t.closest('[data-del]')) {
            await p.remove(path);
            S.edit = null;
            S.rev.edit();
            toast(`Deleted ${path} (Reset in Projects brings a built-in project's files back)`);
            wb.emit('files', 'editor');
          } else if (t.closest('[data-revert]')) {
            const base = p.builtin || p.record.base ? await wb.cfg.projects.builtins.get(p.record.base ?? p.id)?.files() : undefined;
            const orig = base?.[path];
            if (orig === undefined) return;
            await p.write(path, orig);
            delete p.record.files[path];
            await wb.cfg.projects._save(p.record);
            S.rev.edit();
            wb.emit('files', 'editor');
          }
        }),
      );
    },
  };

  // ---------- Settings: the project's compile and run configuration ----------
  V.settings = {
    title: 'Settings',
    on: ['project', 'settings'],
    render(el) {
      if (!needProject(wb, el)) return;
      const p = S.project!;
      const c = p.spec.compile;
      const r = p.spec.run;
      const kv = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => (v === '' ? k : `${k}=${v}`)).join('\n');
      el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="block saveform settings">
        <header><h2>Compile</h2><span class="sub">kept with the project in this browser</span></header>
        <label>translation units, one a line<textarea name="sources" rows="${Math.min(8, c.sources.length + 1)}">${esc(c.sources.join('\n'))}</textarea></label>
        <label>include directories (-I), one a line<textarea name="include" rows="2">${esc(c.include.join('\n'))}</textarea></label>
        <label>macros (-D NAME=VALUE), one a line<textarea name="defines" rows="${Math.min(8, Object.keys(c.defines).length + 1)}">${esc(kv(c.defines))}</textarea></label>
        <label>traced functions (their IR is kept after every pass; * for all, small programs only)<input class="filter" name="trace" value="${esc(c.trace.join(' '))}"></label>
        <label class="inline"><input type="checkbox" name="optimize" ${c.optimize ? 'checked' : ''}> the optimizer (off: -O0)</label>
        <label>runtime profiling (counters the compiler adds after the optimizer; the Profile view shows them)<select name="profile">${[['', 'off'], ['calls', 'calls per function'], ['blocks', 'calls and basic blocks (hot lines)'], ['time', 'calls, blocks and time per function (slower)']].map(([v, t]) => `<option value="${v}" ${(c.profile ?? '') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>the front end's options (JSON)<input class="filter mono" name="options" value="${esc(JSON.stringify(c.options))}"></label>
        <header><h2>Run</h2><span class="sub">runs as ${esc(r.kind)}</span></header>
        <label>arguments (space-separated)<input class="filter" name="args" value="${esc(r.args.join(' '))}"></label>
        <label>stdin<textarea name="stdin" rows="3">${esc(r.stdin)}</textarea></label>
        <div class="row"><button class="btn primary sm" data-save>Save</button><button class="btn sm" data-saverun>Save and compile</button></div>
      </div></div></div>`;
      const val = (n: string) => el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name=${n}]`)!.value;
      const lines = (n: string) => val(n).split('\n').map(s => s.trim()).filter(Boolean);
      el.onclick = guarded(async (e: MouseEvent) => {
        const t = e.target as Element;
        if (!t.closest('[data-save]') && !t.closest('[data-saverun]')) return;
        const defines: Record<string, string> = {};
        for (const l of lines('defines')) {
          const k = l.indexOf('=');
          if (k < 0) defines[l] = '';
          else defines[l.slice(0, k).trim()] = l.slice(k + 1).trim();
        }
        let options: Record<string, unknown>;
        try {
          options = JSON.parse(val('options') || '{}');
        } catch (err) {
          throw new Error(`the options are not JSON: ${(err as Error).message}`);
        }
        await p.update({
          compile: { ...c, sources: lines('sources'), include: lines('include'), defines, trace: val('trace').split(/[\s,]+/).filter(Boolean), optimize: el.querySelector<HTMLInputElement>('[name=optimize]')!.checked, options, profile: el.querySelector<HTMLSelectElement>('[name=profile]')!.value },
          run: { ...r, args: val('args').split(/\s+/).filter(Boolean), stdin: val('stdin') },
        });
        S.rev.edit();
        toast('Saved');
        wb.emit('settings', 'files');
        if (t.closest('[data-saverun]')) await wb.compile();
      });
    },
  };

  // ---------- Source ----------
  let srcList: VList | null = null;
  V.source = {
    title: 'Source',
    on: ['source', 'project', 'compile', 'select', 'loc', 'step', 'fn'],
    count: () => (S.file ? S.file.replace(/^.*\//, '') : ''),
    render(el) {
      if (!needProject(wb, el)) return;
      const p = S.project!;
      const path = S.file;
      const own = path ? p.read(path) : undefined;
      if (!path) return empty(el, 'Pick a file in the Files view.');
      const show = (text: string) => {
        const lines = text.split('\n');
        const lang: Lang = langOf(path);
        // the lines the shown IR came from, and the selected one
        const { snap } = wb.snapshotAt(S.fn, wb.stepIndex(S.fn));
        const mapped = new Set<number>();
        for (const l of snap?.lines ?? []) {
          const loc = l.loc && parseLoc(l.loc);
          if (loc && loc.file === path) mapped.add(loc.line - 1);
        }
        const selLine = S.loc && S.loc.file === path ? S.loc.line - 1 : -1;
        const diags = new Map<number, string>();
        for (const d of S.summary?.diagnostics ?? []) if (d.file === path && d.line) diags.set(d.line - 1, d.message);
        el.innerHTML = `<div class="tabbody col"><div class="toolbar"><span class="lbl mono">${esc(path)}</span><span class="dim">${lines.length.toLocaleString('en')} lines${own === undefined ? ' · read by the compile' : ''}${mapped.size ? ` · ${mapped.size} lines in ${esc(S.fn ?? '')}'s IR (marked)` : ''}</span><span class="sp"></span>${own !== undefined ? '<button class="btn sm" data-edit>Edit</button>' : ''}</div><div class="vlhost"></div>${diags.size ? `<div class="ed-foot bad">${esc([...diags].map(([l, m]) => `line ${l + 1}: ${m}`).join(' · ').slice(0, 400))}</div>` : ''}</div>`;
        srcList = new VList(el.querySelector('.vlhost')!, {
          count: lines.length,
          line: i => highlight(lines[i], lang),
          gutter: i => String(i + 1),
          cls: i => `${i === selLine ? 'hl' : ''}${mapped.has(i) ? ' mapped' : ''}${diags.has(i) ? ' diag' : ''}`,
          at: selLine >= 0 ? selLine : diags.size ? [...diags.keys()][0] : undefined,
          onClick: i => {
            S.loc = { file: path, line: i + 1 };
            wb.emit('loc');
          },
        });
        el.querySelector('[data-edit]')?.addEventListener('click', () => {
          S.edit = path;
          wb.open('editor');
          wb.emit('editor');
        });
      };
      if (own !== undefined) return show(own);
      el.innerHTML = '<div class="tabbody col"><p class="empty padded">Loading…</p></div>';
      void wb.connection().then(c => c.client.file(path)).then(t => (t === null ? empty(el, `${esc(path)} is not in the project, nor read by the last compile.`) : show(t)), e => empty(el, esc((e as Error).message)));
    },
  };

  // ---------- Passes: the compile's stages, and the traced function's steps ----------
  V.passes = {
    title: 'Passes',
    on: ['compile', 'output', 'fn', 'step'],
    count: () => (S.summary ? S.summary.trace.stages.length : ''),
    render(el) {
      if (!needProject(wb, el)) return;
      const sum = S.summary;
      if (!sum) return empty(el, 'Compile (the header, or Ctrl+Enter) to see the stages and passes, with their times.');
      const out = S.outputs.get(S.target);
      const stages: Stage[] = [...sum.trace.stages, ...(out?.trace.stages ?? [])];
      const max = Math.max(1, ...stages.map(s => s.ms));
      const groups = new Map<string, Stage[]>();
      for (const s of stages) {
        if (!groups.has(s.group)) groups.set(s.group, []);
        groups.get(s.group)!.push(s);
      }
      const fn = S.fn;
      const steps = wb.steps(fn);
      const cur = wb.stepIndex(fn);
      el.innerHTML = `<div class="tabbody col"><div class="scroll"><table class="rt stages"><tr><th>stage</th><th class="num">runs</th><th class="num">time</th><th></th></tr>${[...groups]
        .map(([g, list]) => `<tr class="grprow"><td colspan="2"><b>${esc(g)}</b></td><td class="num">${ms(list.reduce((n, s) => n + s.ms, 0))}</td><td></td></tr>` + list.map(s => `<tr><td>${esc(s.name)}</td><td class="num">${s.runs}</td><td class="num">${ms(s.ms)}</td><td class="barcell"><span class="bar" style="width:${((100 * s.ms) / max).toFixed(1)}%"></span></td></tr>`).join(''))
        .join('')}<tr class="grprow"><td><b>total</b></td><td></td><td class="num"><b>${ms(sum.ms + (out?.ms ?? 0))}</b></td><td></td></tr></table>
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
      const prev = at > 0 ? wb.snapshotAt(fn, at - 1) : { snap: null as IRSnapshot | null, at: -1 };
      const step = steps[k];
      const changedIdx = steps.map((s, i) => (s.ir ? i : -1)).filter(i => i >= 0);
      const prevChanged = [...changedIdx].reverse().find(i => i < k);
      const nextChanged = changedIdx.find(i => i > k);
      const head = `<div class="toolbar">${fnPicker()}<select data-steppick>${steps.map((s, i) => `<option value="${i}" ${i === k ? 'selected' : ''}>${esc(stepLabel(s, i))}</option>`).join('')}</select><button class="btn sm" data-prev ${prevChanged === undefined ? 'disabled' : ''} title="The previous step that changed the function">◀</button><button class="btn sm" data-next ${nextChanged === undefined ? 'disabled' : ''} title="The next step that changed the function">▶</button><div class="seg sm"><button class="${S.diff ? '' : 'on'}" data-mode="ir">IR</button><button class="${S.diff ? 'on' : ''}" data-mode="diff" title="The changes this step made (to the IR before it)">diff</button></div><span class="sp"></span><span class="dim">${snap ? `${esc(snap.ir)} · ${snap.blocks.length} blocks · ${snap.lines.length} lines` : ''}</span></div>`;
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
      const note = `<div class="ir-note dim">${esc(step.group)}/${esc(step.stage)}${at !== k ? ` (no change; the IR is step ${at}'s)` : ''}${S.diff && prev.snap ? ` · against step ${prev.at}` : ''}</div>`;
      if (S.diff && prev.snap) {
        const d = diffLines(
          prev.snap.lines.map(l => l.text),
          snap.lines.map(l => l.text),
        );
        const st = diffStats(d);
        el.innerHTML = `<div class="tabbody col">${head}${note.replace('</div>', ` · <span class="good">+${st.added}</span> <span class="bad">−${st.removed}</span></div>`)}<div class="vlhost"></div></div>`;
        const firstChange = d.findIndex(o => o.op !== '=');
        irList = new VList(el.querySelector('.vlhost')!, {
          count: d.length,
          line: i => highlight(d[i].text, 'ir'),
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
        const at0 = lines.findIndex(l => (selRef && l.ref === selRef) || (locKey !== null && locOf(l) === locKey));
        irList = new VList(el.querySelector('.vlhost')!, {
          count: lines.length,
          line: i => {
            const l = lines[i];
            const loc = l.loc ? parseLoc(l.loc) : null;
            return highlight(l.text, 'ir') + (loc ? `<span class="loc" title="${esc(l.loc!)}">${esc(loc.file.replace(/^.*\//, ''))}:${loc.line}</span>` : '');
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
        if (t) void wb.select(snap.ir, snap.fn, t.dataset.ref!);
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
      if (!sel) return empty(el, 'Click a value in the IR view (or a node in the CFG): where it came from shows here: the passes and rules that made and changed it (the toolkit records them), the values it was made from, back to the C source line.');
      const L = S.lineage;
      if (!L) {
        el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="doc related"><h4>${esc(sel.ref)} in ${esc(sel.fn)}</h4><p class="${S.lineageError ? 'bad' : 'dim'}">${esc(S.lineageError ?? 'asking the compiler…')}</p>${S.lineageError ? '<p class="note">Lineage reads the IR the compiler keeps: mid after the optimizer, and each target\'s IR once its Output was made. A value an earlier pass removed is not in it.</p>' : ''}</div></div></div>`;
        return;
      }
      const ref = (r: string) => `<button class="nid" data-ref="${esc(r)}">${esc(r)}</button>`;
      el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="doc related">
        <h4>${esc(sel.ir)} · ${esc(L.fn)} · ${esc(L.ref)}</h4><pre class="src">${highlight(L.text, 'ir')}</pre>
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

  // ---------- Output ----------
  let outList: VList | null = null;
  V.output = {
    title: 'Output',
    on: ['compile', 'output', 'fn'],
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
          if (!b) return;
          S.target = b.dataset.target!;
          wb.emit('output', 'select');
        });
      if (!o) {
        el.innerHTML = `<div class="tabbody col"><div class="toolbar">${seg}</div><p class="empty padded">Making the ${esc(S.target)} output…</p></div>`;
        wire();
        void wb.output(S.target).catch(e => {
          el.querySelector('.empty')!.innerHTML = `<span class="bad">${esc((e as Error).message.split('\n')[0])}</span>`;
        });
        return;
      }
      const lines = o.text.split('\n');
      const fns = Object.keys(o.index).sort();
      const lang: Lang = S.target === 'wasm' ? 'wat' : 'asm';
      const start = S.fn && o.index[S.fn] !== undefined ? o.index[S.fn] : -1;
      el.innerHTML = `<div class="tabbody col"><div class="toolbar">${seg}<select data-jump title="Go to a function">${['<option value="">function…</option>', ...fns.map(f => `<option ${f === S.fn ? 'selected' : ''}>${esc(f)}</option>`)].join('')}</select><span class="sp"></span><span class="dim">${lines.length.toLocaleString('en')} lines${o.binary ? ` · ${bytes(o.binary.length)}` : ''} · ${ms(o.ms)}</span></div><div class="vlhost"></div></div>`;
      wire();
      outList = new VList(el.querySelector('.vlhost')!, {
        count: lines.length,
        line: i => highlight(lines[i], lang),
        gutter: i => String(i + 1),
        cls: i => (i === start ? 'hl' : ''),
        at: start >= 0 ? start : undefined,
      });
      el.querySelector<HTMLSelectElement>('[data-jump]')!.onchange = e => {
        const f = (e.target as HTMLSelectElement).value;
        if (f && o.index[f] !== undefined) outList!.scrollTo(o.index[f], false);
      };
    },
  };

  // ---------- Run ----------
  let session: RunSession | null = null;
  let runHost: HTMLElement | null = null;
  /** the project the Run view's screen and buttons were made for */
  let hostProject: string | null = null;
  V.run = {
    title: 'Run',
    on: ['project', 'run'],
    render(el) {
      if (!needProject(wb, el)) return;
      const p = S.project!;
      const runner = wb.cfg.runners[p.spec.run.kind];
      // a running program keeps its screen: the view moves it into the new body
      if (runHost && session && S.running === session && hostProject === p.id) {
        el.innerHTML = '';
        el.appendChild(runHost);
        return;
      }
      el.innerHTML = `<div class="tabbody col runview"><div class="toolbar"><button class="btn primary sm" data-run ${runner ? '' : 'disabled'}>Run</button><button class="btn sm" data-stop disabled>Stop</button><span class="dim">${runner ? esc(runner.title) : `no runner for ${esc(p.spec.run.kind)}`} · ${esc([p.id, ...p.spec.run.args].join(' '))}</span></div><div class="screen"></div><div class="termhost"></div></div>`;
      runHost = el.firstElementChild as HTMLElement;
      hostProject = p.id;
      const host = runHost;
      const term = new Terminal(host.querySelector('.termhost')!);
      const screen = host.querySelector<HTMLElement>('.screen')!;
      const runBtn = host.querySelector<HTMLButtonElement>('[data-run]')!;
      const stopBtn = host.querySelector<HTMLButtonElement>('[data-stop]')!;
      runBtn.onclick = guarded(async () => {
        if (!runner) return;
        // the old session ends first: a profiled one waits for its counters (up to 300 ms), and its end must not reach
        // the new session's terminal and Stop button (PR #24 review)
        const old = session;
        if (old) {
          runBtn.disabled = true;
          old.stop();
          await old.done;
        }
        term.clear();
        term.closePrompt();
        screen.innerHTML = '';
        runBtn.disabled = true;
        term.write('compiling…\n', 'note');
        const o = await wb.output('wasm');
        if (!o?.binary) {
          term.write('the compile failed: see Source and Console\n', 'err');
          runBtn.disabled = false;
          return;
        }
        term.write(`running ${p.id} (${bytes(o.binary.length)} of Wasm)\n`, 'note');
        const s = await runner.start({
          wasm: o.binary,
          spec: p.spec.run,
          project: p,
          term,
          screen,
          external: name => wb.external(name, p.spec.run.external[name] ?? name, (n, about) => askFile(screen, n, about)),
          log: (text, bad) => wb.log(bad ? 'error' : 'run', text),
          profile: o.profile,
          setProfile: (data, what) => {
            S.profile = { data, what, at: Date.now(), project: p.id };
            wb.emit('profile');
          },
        });
        session = s;
        S.running = s;
        wb.emit('profile');
        stopBtn.disabled = false;
        runBtn.disabled = false;
        runBtn.textContent = 'Run again';
        wb.log('run', `${p.id}: started`);
        s.done.then(code => {
          if (S.running === s) S.running = null;
          wb.emit('profile');
          wb.log('run', `${p.id}: ${code === null ? 'stopped' : `exited with ${code}`}`);
          if (session !== s) return; // a newer run owns the terminal and the Stop button
          stopBtn.disabled = true;
          term.write(code === null ? '\n[stopped]\n' : `\n[exit ${code}]\n`, 'note');
        });
      });
      stopBtn.onclick = () => session?.stop();
    },
  };

  // ---------- Profile: what a profiled run counted ----------
  let profTab: 'functions' | 'blocks' | 'lines' = 'functions';
  V.profile = {
    title: 'Profile',
    on: ['profile', 'project', 'compile', 'settings', 'run'],
    count: () => (S.profile && S.profile.project === S.project?.id ? S.profile.data.functions.length : ''),
    render(el) {
      if (!needProject(wb, el)) return;
      const p = S.project!;
      const mode = p.spec.compile.profile ?? '';
      const prof = S.profile && S.profile.project === p.id ? S.profile : null;
      const canSnap = !!S.running?.snapshot;
      const head = `<div class="toolbar"><div class="seg sm">${(['functions', 'blocks', 'lines'] as const).map(t => `<button class="${t === profTab ? 'on' : ''}" data-ptab="${t}">${t}</button>`).join('')}</div><button class="btn sm" data-snap ${canSnap ? '' : 'disabled'} title="Read the running program's counters now">Snapshot</button><span class="sp"></span><span class="dim">${prof ? `${esc(prof.what)} · ${new Date(prof.at).toLocaleTimeString()}` : ''}</span></div>`;
      if (!prof) {
        el.innerHTML = `<div class="tabbody col">${head}<div class="scroll"><div class="doc"><p class="empty">${mode ? `This project is compiled with profiling (${esc(mode)}). Run it: its profile shows here when it ends${canSnap ? ', or now with Snapshot' : ' (or with Snapshot while it runs)'}.` : 'No profile yet. Turn on <b>runtime profiling</b> in Settings (calls; blocks for hot loops and lines; time for self and inclusive time), compile, and run.'}</p><p class="note">The compiler adds counters to the program after its optimizer, so the profile describes the optimized code. Each counter is a load, an add and a store; timing reads a clock twice per call and slows small functions much more than large ones.</p></div></div></div>`;
      } else {
        const d = prof.data;
        const timed = d.functions.some(f => f.inclNs !== undefined);
        const totalCalls = d.functions.reduce((n, f) => n + f.calls, 0);
        const totalSelf = timed ? d.functions.reduce((n, f) => n + Math.max(0, f.selfNs ?? 0), 0) : 0;
        const totalWork = d.lines.reduce((n, l) => n + l.work, 0) || 1;
        const pct = (x: number, t: number) => (t ? ((100 * x) / t).toFixed(1) + '%' : '');
        const msOf = (ns?: number) => (ns === undefined ? '' : (ns / 1e6).toFixed(3));
        const traced = new Set(Object.keys(S.summary?.trace.functions ?? {}));
        const fnCell = (f: string) => `<button class="link mono" data-pfn="${esc(f)}" title="${traced.has(f) ? 'its passes and IR' : 'its code in the output (trace it in Settings for its passes)'}">${esc(f)}</button>`;
        const lineCell = (l: string) => {
          const k = l.lastIndexOf(':');
          return `<button class="link mono" data-pline="${esc(l)}">${esc(short(l.slice(0, k).replace(/^.*\//, ''), 28))}:${esc(l.slice(k + 1))}</button>`;
        };
        let table = '';
        if (profTab === 'functions')
          table = `<table class="rt"><tr><th>function</th><th class="num">calls</th>${timed ? '<th class="num">self ms</th><th class="num">self</th><th class="num">incl ms</th>' : '<th class="num">of calls</th>'}<th>source</th></tr>${d.functions
            .slice(0, 300)
            .map(f => `<tr><td>${fnCell(f.name)}</td><td class="num">${f.calls.toLocaleString('en')}</td>${timed ? `<td class="num">${msOf(f.selfNs)}</td><td class="num">${pct(Math.max(0, f.selfNs ?? 0), totalSelf)}</td><td class="num">${msOf(f.inclNs)}</td>` : `<td class="num">${pct(f.calls, totalCalls)}</td>`}<td>${f.loc ? lineCell(f.loc.replace(/:\d+$/, '')) : ''}</td></tr>`)
            .join('')}</table>`;
        else if (profTab === 'blocks')
          table = d.blocks.length
            ? `<table class="rt"><tr><th>function</th><th>block</th><th class="num">count</th><th class="num">values</th><th class="num">work</th><th>lines</th></tr>${d.blocks
                .slice(0, 300)
                .map(b => `<tr><td>${fnCell(b.fn)}</td><td class="mono">${esc(b.block)}</td><td class="num">${b.count.toLocaleString('en')}</td><td class="num">${b.values}</td><td class="num">${pct(b.count * b.values, totalWork)}</td><td>${b.lines.slice(0, 3).map(lineCell).join(' ')}</td></tr>`)
                .join('')}</table>`
            : '<p class="empty padded">No block counts: profile with blocks or time (Settings).</p>';
        else
          table = d.lines.length
            ? `<table class="rt"><tr><th>line</th><th class="num">executions</th><th class="num">work</th><th class="num">of all</th></tr>${d.lines
                .slice(0, 300)
                .map(l => `<tr><td>${lineCell(`${l.file}:${l.line}`)}</td><td class="num">${l.count.toLocaleString('en')}</td><td class="num">${l.work.toLocaleString('en')}</td><td class="num barcell"><span class="bar" style="width:${((100 * l.work) / totalWork).toFixed(1)}%"></span>${pct(l.work, totalWork)}</td></tr>`)
                .join('')}</table>`
            : '<p class="empty padded">No line counts: profile with blocks or time (Settings).</p>';
        el.innerHTML = `<div class="tabbody col">${head}<div class="scroll">${table}<p class="note padded">${d.functions.length} functions called, ${totalCalls.toLocaleString('en')} calls${timed ? `, ${(totalSelf / 1e6).toFixed(1)} ms of self time` : ''}. Work = count × the block's values (instructions in mid), a proxy for time. Inlined code counts in the function it was inlined into, and maps to the callee's lines.</p></div></div>`;
      }
      el.onclick = (e: MouseEvent) => {
        const t = e.target as Element;
        const tab = t.closest<HTMLElement>('[data-ptab]');
        if (tab) {
          profTab = tab.dataset.ptab as typeof profTab;
          wb.emit('profile');
          return;
        }
        if (t.closest('[data-snap]')) return void S.running?.snapshot?.();
        const fn = t.closest<HTMLElement>('[data-pfn]')?.dataset.pfn;
        if (fn) {
          S.fn = fn;
          if (traced(fn)) wb.open('passes');
          else wb.open('output');
          wb.emit('fn', 'step');
          return;
        }
        const line = t.closest<HTMLElement>('[data-pline]')?.dataset.pline;
        if (line) {
          const k = line.lastIndexOf(':');
          const file = line.slice(0, k).replace(/^\//, '');
          S.file = file;
          S.loc = { file, line: +line.slice(k + 1) };
          wb.open('source');
          wb.emit('source', 'loc');
        }
      };
      const traced = (f: string) => !!S.summary?.trace.functions[f];
    },
  };

  // ---------- Console ----------
  V.console = {
    title: 'Console',
    on: ['console'],
    count: () => (S.console.length ? S.console.length : ''),
    countBad: () => S.console.some(c => c.kind === 'error'),
    render(el) {
      el.innerHTML = `<div class="tabbody col"><div class="toolbar"><span class="dim">compiles, outputs and runs</span><span class="sp"></span><button class="btn sm" data-clear>Clear</button></div><div class="scroll consolelog">${S.console.map(c => `<div class="centry ${c.kind === 'error' ? 'bad' : ''}"><span class="dim">${new Date(c.at).toLocaleTimeString()}</span> ${esc(c.text)}</div>`).join('') || '<p class="empty padded">Nothing yet.</p>'}</div></div>`;
      const log = el.querySelector<HTMLElement>('.consolelog')!;
      log.scrollTop = log.scrollHeight;
      el.querySelector('[data-clear]')!.addEventListener('click', () => {
        S.console = [];
        wb.emit('console');
      });
    },
  };

  // ---------- About ----------
  V.about = {
    title: 'About',
    on: [],
    render(el) {
      el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="doc">${md(wb.cfg.about)}</div></div></div>`;
    },
  };
  void srcList;
  void outList;
  void irList;
  return V;
}

/** ask the user for a file (Doom's WAD): drop it on the screen, or pick it */
export function askFile(screen: HTMLElement, name: string, about: string): Promise<Uint8Array> {
  return new Promise(ok => {
    const box = document.createElement('div');
    box.className = 'dropbox';
    box.innerHTML = `<p><b>${esc(name)}</b> is needed: ${esc(about)}.</p><p>Drop it here, or <label class="btn sm">pick it<input type="file" hidden></label>. It is kept in this browser.</p>`;
    screen.appendChild(box);
    const take = async (f: File | undefined | null) => {
      if (!f) return;
      box.remove();
      ok(new Uint8Array(await f.arrayBuffer()));
    };
    box.querySelector('input')!.addEventListener('change', e => void take((e.target as HTMLInputElement).files?.[0]));
    box.addEventListener('dragover', e => {
      e.preventDefault();
      box.classList.add('over');
    });
    box.addEventListener('dragleave', () => box.classList.remove('over'));
    box.addEventListener('drop', e => {
      e.preventDefault();
      void take(e.dataTransfer?.files?.[0]);
    });
  });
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
