import type { View } from './dock.ts';
import { highlight, langOf } from './md.ts';
import type { Lang } from './md.ts';
import { bytes, esc, guarded, toast } from './ui.ts';
import { VList } from './vlist.ts';
import type { Workbench } from './app.ts';
import { sourceLinks } from './source-links.ts';
import { empty, needProject, parseLoc } from './view-utils.ts';

export function projectViews(wb: Workbench): Record<string, View> {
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
      const cur = S.captured ? null : S.project;
      if (!cur && form === 'dup') form = null;
      const q = filter.toLowerCase();
      const list = S.info.filter(x => !q || `${x.title} ${x.about} ${x.id} ${x.group}`.toLowerCase().includes(q));
      const groups = new Map<string, typeof list>();
      for (const x of list) {
        const g = x.mine ? 'Yours' : x.group;
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g)!.push(x);
      }
      const info = cur ? S.info.find(x => x.id === cur.id) : undefined;
      el.innerHTML = `<div class="tabbody col"><div class="toolbar"><input class="filter" placeholder="Filter ${S.info.length} projects" value="${esc(filter)}" data-pfilter><span class="sp"></span><button class="btn sm" data-new>New</button><button class="btn sm" data-dup ${cur ? '' : 'disabled'} title="Copy the open project, with your edits, into a project of your own">Duplicate</button></div>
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
      if (S.captured) {
        el.innerHTML = '<div class="padded"><button class="btn" data-link="view:source">View captured source</button></div>';
        return;
      }
      const units = new Set(p.spec.compile.sources);
      const read = new Set(S.summary?.files ?? []);
      const lib = [...read].filter(f => !p.files.has(f)).sort();
      const row = (path: string, own: boolean) => {
        const text = own ? p.read(path) ?? '' : '';
        return `<div class="fileitem${S.file === path ? ' on' : ''}"><button class="pitem" data-open="${esc(path)}"><b class="mono">${esc(path)}</b><small>${own ? `${units.has(path) ? 'source · ' : ''}${bytes(text.length)}${p.edited(path) ? ' · <span class="bad">edited here</span>' : ''}` : 'read by the compile'}</small></button>${own ? `<button class="btn sm" data-edit="${esc(path)}" title="Edit">Edit</button>` : ''}</div>`;
      };
      el.innerHTML = `<div class="tabbody col"><div class="toolbar"><b>${esc(p.spec.title)}</b><span class="dim">${p.files.size} files</span><span class="sp"></span><button class="btn sm" data-newfile>New file</button></div>
        ${newFile !== null ? `<div class="block saveform"><label>path <input class="filter" name="fpath" placeholder="${esc(wb.cfg.examplePath)}" value="${esc(newFile)}"></label><div class="row"><button class="btn primary sm" data-makefile>Create</button><button class="btn sm" data-cancelfile>Cancel</button></div></div>` : ''}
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
          await p.write(path, wb.cfg.template(path));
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
      if (S.captured) return empty(el, 'Read-only trace. Open a project to edit.');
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

  // ---------- Source ----------
  let srcList: VList | null = null;
  V.source = {
    title: 'Source',
    on: ['source', 'project', 'compile', 'output', 'select', 'loc', 'step', 'fn'],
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
        el.innerHTML = `<div class="tabbody col"><div class="toolbar"><span class="lbl mono">${esc(path)}</span><span class="dim">${lines.length.toLocaleString('en')} lines${own === undefined ? ' · read by the compile' : ''}${mapped.size ? ` · ${mapped.size} lines in ${esc(S.fn ?? '')}'s IR (marked)` : ''}</span><span class="sp"></span>${own !== undefined && !S.captured ? '<button class="btn sm" data-edit>Edit</button>' : ''}</div><div class="vlhost"></div>${diags.size ? `<div class="ed-foot bad">${esc([...diags].map(([l, m]) => `line ${l + 1}: ${m}`).join(' · ').slice(0, 400))}</div>` : ''}</div>`;
        if (selLine >= 0) sourceLinks(wb, el.querySelector('.tabbody')!, path, selLine + 1);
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
      if (S.captured) return empty(el, 'This file is not in the capture.');
      el.innerHTML = '<div class="tabbody col"><p class="empty padded">Loading…</p></div>';
      const summary = S.summary;
      const current = () => S.project === p && S.summary === summary && S.file === path;
      void wb.connection().then(c => c.client.file(path)).then(t => {
        if (current()) t === null ? empty(el, `${esc(path)} is missing.`) : show(t);
      }, e => { if (current()) empty(el, esc((e as Error).message)); });
    },
  };

  return V;
}
