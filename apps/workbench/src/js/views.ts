import { esc, guarded, toast } from '@go-go-golems/ctk-workbench/page';
import type { Workbench, View } from '@go-go-golems/ctk-workbench/page';
import { guide } from './guide.ts';
import { openTrace } from './import.ts';
import { isNative, nativeNames } from './targets.ts';
import { isSource, modes } from './projects.ts';

export function jsViews(wb: Workbench): Record<string, View> {
  const S = wb.S;
  return {
    about: guide(wb),
    settings: {
      title: 'Settings',
      on: ['project', 'settings', 'files', 'target'],
      render(el) {
        const project = S.project;
        if (!project) return;
        const c = project.spec.compile;
        const sourceMode = c.options.mode as keyof typeof modes;
        const load = `<button class="btn sm" data-load>Import trace…</button><input hidden type="file" accept=".json" data-import>`;
        const wire = () => {
          const input = el.querySelector<HTMLInputElement>('[data-import]')!;
          el.querySelector<HTMLButtonElement>('[data-load]')!.onclick = () => input.click();
          input.onchange = guarded(async () => {
            const file = input.files?.[0];
            input.value = '';
            if (file) await openTrace(wb, file);
          });
        };
        if (S.captured) {
          el.innerHTML = `<div class="block settings"><h2>Read-only trace</h2>
            <p>${esc(c.sources[0])} · ${esc(sourceMode)} · ${esc(c.target)}</p>
            <p>Mid optimization ${c.optimize ? 'on' : 'off'} · ${c.options.train ? 'profiled' : 'unprofiled'}</p>
            <p class="note">Open a project from the header to return to editing.</p>${load}</div>`;
          return wire();
        }
        el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="block saveform settings">
          <header><h2>JavaScript</h2><button class="btn sm" data-link="view:about">Guide</button></header>
          <label>Entry file<select name="entry">${project.paths().filter(isSource).map(path => `<option ${path === c.sources[0] ? 'selected' : ''}>${esc(path)}</option>`).join('')}</select></label>
          <label>Source mode<select name="mode">${Object.entries(modes).map(([key, title]) => `<option value="${key}" ${key === sourceMode ? 'selected' : ''}>${esc(title.split(' · ')[0])}</option>`).join('')}</select></label>
          <p class="note" data-help></p>
          <label>Trace functions (* for all)<input class="filter" name="trace" value="${esc(c.trace.join(' '))}"></label>
          <button class="btn sm" data-saverun>Save and compile</button>
        </div>
        <div class="block saveform settings" data-native>
            <header><h2>Native assembly</h2></header>
            <label class="inline"><input type="checkbox" name="optimize" ${c.optimize !== false ? 'checked' : ''}> Optimize Mid</label>
            <label class="inline"><input type="checkbox" name="train"> Profile once</label>
            <p class="note">Profiling runs the entry in the compiler worker. Use trusted code only. Run always uses Ign.</p>
            <button class="btn primary sm" data-inspect>Inspect ${isNative(S.target) ? nativeNames[S.target] : 'RV32'}</button>
        </div>
        <div class="block">
          <p class="note">Pin a step in IR, change the source or a setting and compile. Compare then shows the pinned step beside the new one.</p>
          ${load}
        </div></div></div>`;
        wire();
        const mode = el.querySelector<HTMLSelectElement>('[name=mode]')!;
        const help = () => {
          el.querySelector('[data-help]')!.textContent = modes[mode.value as keyof typeof modes];
          el.querySelector<HTMLElement>('[data-native]')!.hidden = mode.value === 'modules';
        };
        mode.onchange = help;
        help();
        const save = async (inspect: boolean) => {
          if (S.busy) throw Error('Wait for compilation to finish or cancel it first.');
          const optimize = el.querySelector<HTMLInputElement>('[name=optimize]')!.checked;
          const train = inspect && el.querySelector<HTMLInputElement>('[name=train]')!.checked;
          const entry = el.querySelector<HTMLSelectElement>('[name=entry]')!.value;
          const trace = el.querySelector<HTMLInputElement>('[name=trace]')!.value.split(/[\s,]+/).filter(Boolean);
          await project.update({ compile: { ...c, sources: [entry], trace, optimize, options: { mode: mode.value } } });
          if (S.project !== project) return;
          S.rev.edit();
          toast('Saved');
          wb.emit('settings');
          const pending = wb.compile(train ? { train } : undefined);
          if (inspect && mode.value !== 'modules') {
            if (!isNative(S.target)) wb.setTarget('rv32');
            wb.open('lineage');
            wb.open('ir');
            wb.open('output');
          }
          await pending;
        };
        el.querySelector<HTMLButtonElement>('[data-saverun]')!.onclick = guarded(() => save(false));
        el.querySelector<HTMLButtonElement>('[data-inspect]')!.onclick = guarded(() => save(true));
      },
    },
    diagnostics: {
      title: 'Diagnostics',
      on: ['compile', 'project'],
      count: () => S.summary?.diagnostics.length ?? '',
      render(el) {
        const ds = S.summary?.diagnostics ?? [];
        el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="doc">
          ${ds.map((d, i) => `<p>${d.file ? `<button class="btn sm" data-position="${i}">${esc(d.file)}:${d.line}:${d.col}</button> ` : ''}${esc(d.severity)} · ${esc(d.message)}</p>`).join('') || (S.summary ? 'No diagnostics.' : 'Compile to see diagnostics, refused functions and skipped bytecodes.')}
        </div></div></div>`;
        el.onclick = event => {
          const button = (event.target as Element).closest<HTMLElement>('[data-position]');
          if (!button) return;
          const d = ds[Number(button.dataset.position)];
          S.file = d.file!;
          S.loc = { file: d.file!, line: d.line! };
          wb.open('source');
          wb.emit('source', 'loc');
        };
      },
    },
  };
}
