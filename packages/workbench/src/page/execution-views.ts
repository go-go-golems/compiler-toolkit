import type { View } from './dock.ts';
import { outputView } from './output-view.ts';
import { Terminal } from './terminal.ts';
import { bytes, esc, guarded } from './ui.ts';
import type { RunSession, Workbench } from './app.ts';
import { empty, needProject } from './view-utils.ts';

export function executionViews(wb: Workbench): Record<string, View> {
  const S = wb.S;
  const V: Record<string, View> = {};

  V.output = outputView(wb);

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
