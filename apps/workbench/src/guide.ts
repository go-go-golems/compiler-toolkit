import { esc, guarded, md } from '@go-go-golems/ctk-workbench/page';
import type { View, Workbench } from '@go-go-golems/ctk-workbench/page';

/** Keep the page help in the same tab as the current project's README. */
export function guide(wb: Workbench): View {
  return {
    title: 'Guide',
    on: ['project', 'files'],
    render(el) {
      const project = wb.S.project;
      const text = !wb.S.captured && project?.read('README.md');
      if (!text || !project) {
        el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="doc">${md(wb.cfg.about)}</div></div></div>`;
        return;
      }
      const examples = [...wb.cfg.projects.builtins.values()];
      const i = examples.findIndex(p => p.spec.id === project.id);
      const previous = examples[i - 1]?.spec;
      const next = examples[i + 1]?.spec;
      const navigation = i < 0 ? '' : `<div class="toolbar">
        <button class="btn sm" data-previous ${previous ? '' : 'disabled'} title="${esc(previous?.title ?? '')}">← Previous</button>
        <span class="dim">${i + 1} of ${examples.length}</span>
        <button class="btn sm" data-next-example ${next ? '' : 'disabled'} title="${esc(next?.title ?? '')}">Next →</button>
        <span class="sp"></span><span class="dim">${esc(project.spec.group)}</span></div>`;
      el.innerHTML = `<div class="tabbody col" data-guide>${navigation}
        <div class="scroll"><div class="doc">
          ${md(text)}
          <p><a href="#" class="lablink" data-link="file:${esc(wb.cfg.examplePath)}">${esc(wb.cfg.examplePath)}</a> · <a href="#" class="lablink" data-link="view:ir">IR</a> · <a href="#" class="lablink" data-link="view:run">Run</a> · <a href="#" class="lablink" data-link="view:settings">Settings</a></p>
          <details><summary>Workbench help</summary>${md(wb.cfg.about)}</details>
        </div></div></div>`;
      const open = async (id: string) => {
        await wb.openProject(id, { layout: false });
        wb.open('source');
        wb.open('about');
      };
      if (previous) el.querySelector('[data-previous]')!.addEventListener('click', guarded(() => open(previous.id)));
      if (i >= 0 && next) el.querySelector('[data-next-example]')!.addEventListener('click', guarded(() => open(next.id)));
    },
  };
}
