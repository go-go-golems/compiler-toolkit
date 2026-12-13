import type { Workbench } from './app.ts';

export const empty = (el: HTMLElement, text: string): void => {
  el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="doc"><p class="empty">${text}</p></div></div></div>`;
};
export const needProject = (wb: Workbench, el: HTMLElement): boolean => {
  if (wb.S.project) return true;
  empty(el, 'Open a project from the header or the Projects view.');
  return false;
};
/** `path:line:col` → its parts (paths as the compile saw them: absolute, with '/' first) */
export function parseLoc(loc: string): { file: string; line: number; col: number } | null {
  const m = /^(.*):(\d+):(\d+)$/.exec(loc);
  return m ? { file: m[1].replace(/^\//, ''), line: +m[2], col: +m[3] } : null;
}
export const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
