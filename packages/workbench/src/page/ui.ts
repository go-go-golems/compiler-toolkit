// ui.ts — the small helpers every part of the page shares (ported from IR Workbench's site-src/ui.js): HTML escaping,
// browser storage that never throws, toasts, and handlers whose errors become toasts.

export const esc = (s: unknown): string => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** the target menu's options for `targets`, or null when the menu already shows exactly those targets (by id, in
 *  order). Comparing ids, not counts: the menu starts with one placeholder option, which a one-target adapter would
 *  otherwise match. */
export function targetOptions(shown: readonly string[], targets: readonly { id: string; title: string }[]): string | null {
  if (!targets.length) return null;
  if (shown.length === targets.length && targets.every((t, i) => t.id === shown[i])) return null;
  return targets.map(t => `<option value="${esc(t.id)}">${esc(t.title)}</option>`).join('');
}

export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`no element ${sel}`);
  return el;
};

/** localStorage, or nothing where the browser refuses it */
export const store = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string): void {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  },
};

export function toast(text: string, bad = false): void {
  const box = document.getElementById('toasts');
  if (!box) return;
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : '');
  t.textContent = text.length > 240 ? text.slice(0, 240) + '…' : text;
  box.appendChild(t);
  setTimeout(() => t.remove(), bad ? 6000 : 2600);
}

export function report(e: unknown): void {
  toast(String((e as Error)?.message ?? e).split('\n')[0], true);
  console.error(e);
}

/** a handler whose error (or rejected promise) becomes a toast */
export function guarded<A extends unknown[]>(fn: (...a: A) => unknown): (...a: A) => void {
  return (...a: A) => {
    try {
      const r = fn(...a);
      if (r && typeof (r as Promise<unknown>).then === 'function') (r as Promise<unknown>).catch(report);
    } catch (e) {
      report(e);
    }
  };
}

/** bytes as KiB or MiB */
export function bytes(n: number): string {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KiB` : `${(n / 1048576).toFixed(1)} MiB`;
}

/** milliseconds, readably */
export function ms(n: number): string {
  return n < 1 ? '<1 ms' : n < 1000 ? `${Math.round(n)} ms` : `${(n / 1000).toFixed(n < 10000 ? 2 : 1)} s`;
}
