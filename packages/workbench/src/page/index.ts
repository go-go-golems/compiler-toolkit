// page/index.ts — `@go-go-golems/ctk-workbench/page`: the workbench's page for a front end. startWorkbench writes the
// shell into the body, makes the views and boots: the front end gives how to reach its compiler (a worker), its
// projects, its runners and its about text (WorkbenchConfig). The styles are workbench.css (the build inlines them).

import { LAYOUTS, shellHtml, Workbench } from './app.ts';
import type { WorkbenchConfig } from './app.ts';
import { labLayout } from './lab.ts';
import { makeViews } from './views.ts';

export { Workbench, LAYOUTS, shellHtml } from './app.ts';
export type { AdapterClient, Connection, ConsoleEntry, RunContext, Runner, RunSession, State, WorkbenchConfig } from './app.ts';
export { Dock, C, R, T } from './dock.ts';
export type { Layout, View } from './dock.ts';
export { highlight, langOf, md } from './md.ts';
export { controlField, controlValues } from './controls.ts';
export { Terminal } from './terminal.ts';
export { VList } from './vlist.ts';
export { idbKV } from './idb.ts';
export { askFile, cfgSvg, makeViews, parseLoc } from './views.ts';
export { $, bytes, esc, guarded, ms, store, toast } from './ui.ts';

/** the text of a blob element the build put in the page (<script type="application/octet-stream" id="blob-<id>">) */
export function blobText(id: string): string | null {
  return document.getElementById(`blob-${id}`)?.textContent ?? null;
}

export async function startWorkbench(cfg: WorkbenchConfig): Promise<Workbench> {
  document.body.insertAdjacentHTML('afterbegin', shellHtml(cfg.title, cfg.subtitle, cfg.experiment));
  // the dock holds the views object; the views need the workbench: fill it in after
  const views = {};
  const wb = new Workbench(cfg, views, cfg.experiment ? { ...LAYOUTS, lab: labLayout } : LAYOUTS);
  Object.assign(views, makeViews(wb));
  (globalThis as unknown as { workbench: Workbench }).workbench = wb; // for the console and the smoke tests
  await wb.boot();
  return wb;
}
