// vlist.ts — a virtual list of fixed-height lines: only the lines in view are in the DOM, so a 250,000-line source or
// a 120,000-line listing scrolls as fast as a short one. Lines are HTML (the caller escapes and highlights them).

export interface VListOptions {
  count: number;
  /** a line's HTML (its content only) */
  line: (i: number) => string;
  /** extra classes for a line's element */
  cls?: (i: number) => string;
  /** a gutter's text (a line number) */
  gutter?: (i: number) => string;
  onClick?: (i: number, e: MouseEvent) => void;
  /** pixels per line (the CSS's .vl-row height) */
  height?: number;
  /** the line to scroll to first */
  at?: number;
  /** the scroll position to start at, instead of `at` */
  top?: number;
  /** a list whose rows are selected: its name, and the selected row (-1: none), for assistive technology */
  label?: string;
  selected?: () => number;
}

let lists = 0;

export class VList {
  declare el: HTMLElement;
  declare o: VListOptions;
  declare h: number;
  declare inner: HTMLElement;
  declare drawn: string;
  declare id: string;
  constructor(host: HTMLElement, o: VListOptions) {
    this.o = o;
    this.h = o.height ?? 16;
    this.drawn = '';
    this.id = `vl${++lists}`;
    host.innerHTML = '';
    this.el = document.createElement('div');
    this.el.className = 'vl scroll';
    this.el.tabIndex = 0;
    if (o.selected) {
      this.el.setAttribute('role', 'listbox');
      this.el.setAttribute('aria-label', o.label ?? '');
    }
    this.inner = document.createElement('div');
    this.inner.className = 'vl-inner';
    this.inner.style.height = `${o.count * this.h + 8}px`;
    this.el.appendChild(this.inner);
    host.appendChild(this.el);
    this.el.addEventListener('scroll', () => this.draw());
    if (o.onClick)
      this.inner.addEventListener('click', e => {
        const row = (e.target as Element).closest<HTMLElement>('.vl-row');
        if (row) o.onClick!(+row.dataset.i!, e);
      });
    new ResizeObserver(() => this.draw()).observe(this.el);
    if (o.top !== undefined) this.el.scrollTop = o.top;
    else if (o.at !== undefined) this.scrollTo(o.at, false);
    this.draw();
  }
  /** how many lines fit */
  get page(): number {
    return Math.max(1, Math.floor(this.el.clientHeight / this.h) - 1);
  }
  /** bring line i into view (centred unless it is already visible) */
  scrollTo(i: number, onlyIfHidden = true): void {
    const top = i * this.h;
    const view = this.el.clientHeight || 400;
    if (onlyIfHidden && top >= this.el.scrollTop && top + this.h <= this.el.scrollTop + view) return;
    this.el.scrollTop = Math.max(0, top - view / 3);
    this.draw();
  }
  /** redraw (after the classes changed) */
  redraw(): void {
    const k = this.o.selected?.() ?? -1;
    if (k < 0) this.el.removeAttribute('aria-activedescendant');
    else this.el.setAttribute('aria-activedescendant', `${this.id}-${k}`);
    this.drawn = '';
    this.draw();
  }
  draw(): void {
    const view = this.el.clientHeight || 600;
    const first = Math.max(0, Math.floor(this.el.scrollTop / this.h) - 20);
    const last = Math.min(this.o.count, Math.ceil((this.el.scrollTop + view) / this.h) + 20);
    const key = `${first}:${last}`;
    if (key === this.drawn) return;
    this.drawn = key;
    const g = this.o.gutter;
    const sel = this.o.selected?.();
    let html = '';
    for (let i = first; i < last; i++)
      html += `<div class="vl-row ${this.o.cls ? this.o.cls(i) : ''}" data-i="${i}"${sel === undefined ? '' : ` id="${this.id}-${i}" role="option" aria-selected="${sel === i}"`} style="top:${i * this.h}px">${g ? `<span class="vl-g">${g(i)}</span>` : ''}<span class="vl-t">${this.o.line(i) || ' '}</span></div>`;
    this.inner.innerHTML = html;
  }
}
