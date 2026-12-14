import type { View } from './dock.ts';
import type { Workbench } from './app.ts';
import { md } from './md.ts';
import { esc } from './ui.ts';
import { projectViews } from './project-views.ts';
import { traceViews } from './trace-views.ts';
import { executionViews } from './execution-views.ts';
import { labViews } from './lab.ts';
import { profileViews } from './profile-views.ts';

export { parseLoc } from './view-utils.ts';
export { askFile } from './execution-views.ts';
export { cfgSvg } from './trace-views.ts';

export function makeViews(wb: Workbench): Record<string, View> {
  const S = wb.S;
  const V = {
    ...projectViews(wb),
    ...traceViews(wb),
    ...executionViews(wb),
    ...(wb.cfg.experiment ? labViews(wb) : {}),
    ...(wb.cfg.profiling ? profileViews(wb) : {}),
    ...wb.cfg.views(wb),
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
  V.about ??= {
    title: 'About',
    on: [],
    render(el) {
      el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="doc">${md(wb.cfg.about)}</div></div></div>`;
    },
  };
  return V;
}
