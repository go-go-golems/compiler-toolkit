import type { View } from './dock.ts';
import { highlight } from './md.ts';
import type { Lang } from './md.ts';
import { Terminal } from './terminal.ts';
import { bytes, esc, guarded, ms } from './ui.ts';
import { VList } from './vlist.ts';
import type { RunSession, Workbench } from './app.ts';
import { empty, needProject, parseLoc } from './view-utils.ts';

export function executionViews(wb: Workbench): Record<string, View> {
  const S = wb.S;
  const V: Record<string, View> = {};

  // ---------- Output ----------
  let wholeModule = false;
  let comments = true;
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
          wb.setTarget(b.dataset.target!);
        });
      if (!o) {
        el.innerHTML = `<div class="tabbody col"><div class="toolbar">${seg}</div><p class="empty padded">Making the ${esc(S.target)} output…</p></div>`;
        wire();
        const pending = el.querySelector('.empty')!;
        void wb.output(S.target).catch(e => {
          pending.innerHTML = `<span class="bad">${esc((e as Error).message.split('\n')[0])}</span>`;
        });
        return;
      }
      const lines = o.text.split('\n');
      const fns = Object.keys(o.index).sort();
      const lang: Lang = S.target === 'wasm' ? 'wat' : 'asm';
      const draw = (fn: string) => {
        const start = Object.hasOwn(o.index, fn) ? o.index[fn] : -1;
        const symbol = o.symbols?.[start];
        const single = symbol && !wholeModule;
        const first = single ? start : 0;
        const last = single ? symbol.end : lines.length;
        const display = symbol
          ? `<div class="toolbar">
               <div class="seg sm"><button data-scope="function" class="${single ? 'on' : ''}">Function</button><button data-scope="module" class="${single ? '' : 'on'}">Whole module</button></div>
               <label class="chk"><input type="checkbox" data-comments ${comments ? 'checked' : ''}> Comments</label>
               <span class="dim">${esc(symbol.name)} · code +0x${symbol.offset.toString(16)} · ${Object.keys(o.symbols!).length} functions in module</span>
             </div>` : '';
        el.innerHTML = `<div class="tabbody col"><div class="toolbar">${seg}<select data-jump title="Go to a function">
          <option value="">function…</option>${fns.map(f => `<option ${f === fn ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select>
          <span class="sp"></span><span class="dim">${(last - first).toLocaleString('en')} lines${o.binary ? ` · ${bytes(o.binary.length)} image` : ''} · ${ms(o.ms)}</span>
          </div>${display}<div class="vlhost"></div></div>`;
        wire();
        const list = new VList(el.querySelector('.vlhost')!, {
          count: last - first,
          line: i => {
            const note = o.notes?.[first + i];
            const code = highlight(lines[first + i], lang);
            if (!note) return code;
            const comment = o.symbols && comments ? ` <span class="asm-comment"># ${esc(note.help)}</span>` : '';
            const loc = note.loc ? ` <span class="loc">${esc(note.loc)}</span>` : '';
            return `<span title="${esc(note.help)}">${code}</span>` + comment + loc;
          },
          onClick: i => {
            const loc = parseLoc(o.notes?.[first + i]?.loc ?? '');
            if (!loc) return;
            S.file = loc.file;
            S.loc = loc;
            wb.open('source');
            wb.emit('source', 'loc');
          },
          gutter: i => String(first + i + 1),
          cls: i => (first + i === start ? 'hl' : ''),
          at: start >= 0 ? start - first : undefined,
        });
        el.querySelectorAll<HTMLElement>('[data-scope]').forEach(button => {
          button.onclick = () => {
            wholeModule = button.dataset.scope === 'module';
            draw(fn);
          };
        });
        el.querySelector<HTMLInputElement>('[data-comments]')?.addEventListener('change', e => {
          comments = (e.target as HTMLInputElement).checked;
          list.redraw();
        });
        el.querySelector<HTMLSelectElement>('[data-jump]')!.onchange = e => {
          const f = (e.target as HTMLSelectElement).value;
          if (!f || !Object.hasOwn(o.index, f)) return;
          if (o.symbols) draw(f);
          else list.scrollTo(o.index[f], false);
        };
      };
      draw(S.fn ?? '');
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
      if (S.captured) return empty(el, 'Read-only trace. Open a project to run it.');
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
        const o = await wb.output(runner.target);
        if (p !== S.project) return;
        if (!o) {
          term.write('the compile failed: see Source and Console\n', 'err');
          runBtn.disabled = false;
          return;
        }
        term.write(`running ${p.id} (${o.binary ? bytes(o.binary.length) + ' of ' : ''}${esc(o.target)})\n`, 'note');
        const s = await runner.start({
          output: o,
          spec: p.spec.run,
          project: p,
          term,
          screen,
          external: name => wb.external(name, p.spec.run.external[name] ?? name, (n, about) => askFile(screen, n, about)),
          log: (text, bad) => wb.log(bad ? 'error' : 'run', text),
          setProfile: (data, what) => {
            S.profile = { data, what, at: Date.now(), project: p.id };
            wb.emit('profile');
          },
        });
        if (p !== S.project) return s.stop();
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
