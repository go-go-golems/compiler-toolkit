// dock.ts — the dock (ported from IR Workbench's site-src/dock.js). A layout is a tree of splits (rows and columns, with
// sizes) whose leaves are tiles of tabs. Drag a tab by its label onto another tile's tab strip to move it there, onto
// a tile to add it, or onto a tile's edge to split that tile; drag a gutter to resize (or focus it and use the arrow
// keys). Tabs close with ×, + adds a view, ⤢ maximizes a tile, and the Layout menu offers the layout presets (the
// dock's own presets: a project names the one it opens in). The layout is kept in this browser. On a narrow screen
// every view is a tab of one tile.

import { esc, store, toast } from './ui.ts';

export interface View {
  title: string;
  /** the events that rerender it (besides being shown) */
  on?: string[];
  /** a small count on its tab */
  count?: () => string | number | null | undefined;
  countBad?: () => boolean;
  render(el: HTMLElement): void;
}

interface Tile {
  type: 'tile';
  id?: string;
  tabs: string[];
  active: string;
  size: number;
  el?: HTMLElement;
}
interface Split {
  type: 'split';
  dir: 'row' | 'col';
  children: Node[];
  size: number;
  el?: HTMLElement;
}
type Node = Tile | Split;

export interface Layout {
  title: string;
  about: string;
  make: () => Node;
}

export const T = (tabs: string[], size = 1): Tile => ({ type: 'tile', tabs, active: tabs[0], size });
export const R = (children: Node[], size = 1): Split => ({ type: 'split', dir: 'row', children, size });
export const C = (children: Node[], size = 1): Split => ({ type: 'split', dir: 'col', children, size });

const leaves = (node: Node | null, out: Tile[] = []): Tile[] => {
  if (!node) return out;
  if (node.type === 'tile') out.push(node);
  else node.children.forEach(c => leaves(c, out));
  return out;
};

function parentOf(node: Node, target: Node, parent: Split | null = null): Split | null | undefined {
  if (node === target) return parent;
  if (node.type === 'split')
    for (const c of node.children) {
      const p = parentOf(c, target, node);
      if (p !== undefined) return p;
    }
  return undefined;
}

interface Target {
  kind: 'tab' | 'split' | 'center';
  tile: Tile;
  index?: number;
  side?: 'left' | 'right' | 'top' | 'bottom';
  rect: { left: number; top: number; width: number; height: number };
  label?: string;
  marker?: boolean;
}

export interface DockOptions {
  root: HTMLElement;
  views: Record<string, View>;
  layouts: Record<string, Layout>;
  /** the layout used when none is saved */
  initial: string;
  /** the localStorage key of the saved layout */
  key: string;
  /** a tab was clicked */
  onOpen?: (view: string) => void;
  /** the user changed the layout by hand (true), or picked one of the layouts (false) */
  onUserChange?: (custom: boolean) => void;
}

const SIDES = { left: 'Split: new tile on the left', right: 'Split: new tile on the right', top: 'Split: new tile above', bottom: 'Split: new tile below' };

/** the part of a view the keys act on: its list, or what scrolls */
function focusIn(body: HTMLElement): void {
  const el = body.querySelector<HTMLElement>('.vl') ?? body.querySelector<HTMLElement>('.scroll') ?? body;
  if (el.tabIndex < 0) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

/** A view that renders again gives the keyboard back to the control that had it (data-focus), or else to its list. */
function keepFocus(body: HTMLElement, render: () => void): void {
  const had = document.activeElement as HTMLElement | null;
  const inside = !!had && body.contains(had);
  const name = inside ? had.closest<HTMLElement>('[data-focus]')?.dataset.focus : undefined;
  render();
  if (!inside || body.contains(document.activeElement)) return;
  const again = name ? body.querySelector<HTMLButtonElement>(`[data-focus="${name}"]`) : null;
  if (again && !again.disabled) again.focus({ preventScroll: true });
  else focusIn(body);
}

export class Dock {
  declare o: DockOptions;
  declare root: Node | null;
  declare tiles: Map<string, Tile>;
  declare maxed: string | null;
  declare narrow: boolean;
  declare drag: { view: string; from: Tile; x0: number; y0: number; started: boolean; tg: Target | null; ghost?: HTMLElement } | null;
  declare nextId: number;
  declare suppressClick: boolean;
  constructor(o: DockOptions) {
    this.o = o;
    this.root = null;
    this.tiles = new Map();
    this.maxed = null;
    this.narrow = false;
    this.drag = null;
    this.nextId = 1;
    this.suppressClick = false;
    this.listen();
  }
  get views(): Record<string, View> {
    return this.o.views;
  }
  known(v: string): boolean {
    return !!this.o.views[v];
  }

  // ---------- the tree ----------
  normalize(node: Node | null, seen = new Set<string>()): Node | null {
    if (!node) return null;
    if (node.type === 'tile') {
      node.tabs = (node.tabs || []).filter(v => this.known(v) && !seen.has(v));
      node.tabs.forEach(v => seen.add(v));
      if (!node.tabs.length) return null;
      if (!node.tabs.includes(node.active)) node.active = node.tabs[0];
      if (!node.id) node.id = 't' + this.nextId++;
      node.size = +node.size > 0 ? +node.size : 1;
      return node;
    }
    const kids: Node[] = [];
    for (const c of node.children || []) {
      const n = this.normalize(c, seen);
      if (!n) continue;
      if (n.type === 'split' && n.dir === node.dir) {
        // a row inside a row is one row
        const sum = n.children.reduce((s, k) => s + k.size, 0);
        for (const k of n.children) {
          k.size = (n.size * k.size) / sum;
          kids.push(k);
        }
      } else kids.push(n);
    }
    if (!kids.length) return null;
    if (kids.length === 1) {
      kids[0].size = node.size || 1;
      return kids[0];
    }
    node.children = kids;
    node.size = +node.size > 0 ? +node.size : 1;
    return node;
  }
  save(): void {
    if (!this.narrow) store.set(this.o.key, JSON.stringify(this.root, (k, v) => (k === 'el' ? undefined : v)));
  }
  load(): Node {
    try {
      const t = JSON.parse(store.get(this.o.key) || 'null') as Node | null;
      const n = t && this.normalize(t);
      if (n) {
        for (const l of leaves(n)) this.nextId = Math.max(this.nextId, (+String(l.id).slice(1) || 0) + 1);
        // views added since the layout was saved go to the largest tile
        const shown = new Set(leaves(n).flatMap(l => l.tabs));
        const missing = Object.keys(this.o.views).filter(v => !shown.has(v));
        if (missing.length) leaves(n).sort((a, b) => b.size - a.size)[0].tabs.push(...missing);
        return n;
      }
    } catch {
      /* a broken saved layout falls back to the default */
    }
    return this.normalize(this.o.layouts[this.o.initial].make())!;
  }

  // ---------- rendering ----------
  tileEl(t: Tile): HTMLElement {
    const el = document.createElement('section');
    el.className = 'tile' + (this.maxed === t.id ? ' maxed' : '');
    el.dataset.tile = t.id;
    el.innerHTML = `<div class="dstrip"><div class="dtabs"></div><span class="sp"></span><button class="tabact plus" data-act="add" title="Add a view to this tile">+</button><button class="tabact" data-act="max" title="${this.maxed === t.id ? 'Restore the layout' : 'Maximize this tile'}">${this.maxed === t.id ? '⤡' : '⤢'}</button></div><div class="tilebody"></div>`;
    t.el = el;
    this.tiles.set(t.id!, t);
    return el;
  }
  nodeEl(node: Node): HTMLElement {
    if (node.type === 'tile') return this.tileEl(node);
    const el = document.createElement('div');
    el.className = 'dsplit ' + node.dir;
    node.children.forEach((c, i) => {
      if (i) el.appendChild(this.gutter(node, i - 1));
      const k = this.nodeEl(c);
      k.style.flex = `${c.size} 1 0`;
      el.appendChild(k);
    });
    node.el = el;
    return el;
  }
  build(): void {
    const dock = this.o.root;
    this.narrow = window.innerWidth < 760;
    dock.innerHTML = '';
    this.tiles.clear();
    if (this.narrow) {
      const saved = store.get('wb.narrow.active');
      const tabs = Object.keys(this.o.views);
      const one: Tile = { type: 'tile', id: 'one', tabs, active: saved && tabs.includes(saved) ? saved : tabs[0], size: 1 };
      dock.appendChild(this.tileEl(one));
    } else {
      if (!this.root) this.root = this.load();
      const maxed = this.maxed ? leaves(this.root).find(t => t.id === this.maxed) : undefined;
      if (this.maxed && !maxed) this.maxed = null;
      dock.appendChild(maxed ? this.tileEl(maxed) : this.nodeEl(this.root));
    }
    for (const t of this.tiles.values()) {
      this.renderStrip(t);
      this.renderTile(t);
    }
  }
  renderStrip(t: Tile): void {
    const strip = t.el!.querySelector<HTMLElement>('.dtabs')!;
    const single = !this.narrow && leaves(this.root).length === 1 && t.tabs.length === 1;
    strip.innerHTML = t.tabs
      .map(v => {
        const view = this.o.views[v] ?? { title: v };
        let count: unknown = null;
        let bad = false;
        try {
          count = view.count ? view.count() : null;
          bad = !!view.countBad?.();
        } catch {
          count = null;
        }
        const c = count !== null && count !== undefined && count !== '' ? ` <span class="count${bad ? ' bad' : ''}">${esc(count)}</span>` : '';
        return `<div class="dtab${v === t.active ? ' on' : ''}" data-view="${esc(v)}"><button class="lbl" title="${this.narrow ? '' : 'Drag to move this view, or onto an edge to split'}">${esc(view.title)}${c}</button>${this.narrow || single ? '' : `<button class="x" data-close="${esc(v)}" title="Close ${esc(view.title)}">×</button>`}</div>`;
      })
      .join('');
    const on = strip.querySelector<HTMLElement>('.dtab.on');
    if (on && (on.offsetLeft < strip.scrollLeft || on.offsetLeft + on.offsetWidth > strip.scrollLeft + strip.clientWidth)) strip.scrollLeft = on.offsetLeft - 8;
  }
  renderTile(t: Tile): void {
    const body = t.el!.querySelector<HTMLElement>('.tilebody')!;
    const view = this.o.views[t.active];
    if (!view) {
      body.innerHTML = `<p class="empty padded">No view ${esc(t.active)}</p>`;
      return;
    }
    try {
      keepFocus(body, () => view.render(body));
    } catch (e) {
      body.innerHTML = `<div class="fail padded"><b>This view failed.</b> ${esc((e as Error).message)}</div>`;
      console.error(e);
    }
  }
  /** rerender the strips, and the views listening to one of the events (all of them without `which`) */
  refresh(which?: string[]): void {
    for (const t of this.tiles.values()) {
      this.renderStrip(t);
      const v = this.o.views[t.active];
      if (!which || (v && v.on && v.on.some(e => which.includes(e))) || which.includes(t.active)) this.renderTile(t);
    }
  }
  refreshStrips(): void {
    for (const t of this.tiles.values()) this.renderStrip(t);
  }
  where(view: string): Tile | null {
    return [...this.tiles.values()].find(t => t.tabs.includes(view)) ?? null;
  }
  /** the view the keyboard is in */
  focused(): string | null {
    return [...this.tiles.values()].find(t => t.el?.querySelector('.tilebody')?.contains(document.activeElement))?.active ?? null;
  }
  /** show a view and give it the keyboard */
  focus(view: string): void {
    if (!this.open(view)) return;
    focusIn(this.where(view)!.el!.querySelector<HTMLElement>('.tilebody')!);
  }
  /** whether a view is on screen (the active tab of a tile) */
  shown(view: string): boolean {
    return [...this.tiles.values()].some(t => t.active === view);
  }
  open(view: string): boolean {
    if (!this.known(view)) return false;
    let t = this.where(view);
    if (!t && !this.narrow) {
      this.maxed = null;
      const all = leaves(this.root);
      t = all.find(x => x.tabs.includes(view)) ?? null;
      if (!t) {
        const area = (x: Tile) => {
          const r = x.el ? x.el.getBoundingClientRect() : { width: 0, height: 0 };
          return r.width * r.height;
        };
        t = all.slice().sort((a, b) => area(b) - area(a))[0];
        t.tabs.push(view);
      }
      t.active = view;
      this.save();
      this.build();
      return true;
    }
    if (!t && this.narrow) {
      store.set('wb.narrow.active', view);
      this.build();
      return true;
    }
    if (!t) return false;
    if (t.active === view) return true;
    t.active = view;
    if (this.narrow) store.set('wb.narrow.active', view);
    else this.save();
    this.renderStrip(t);
    this.renderTile(t);
    return true;
  }
  applyLayout(name: string): void {
    const L = this.o.layouts[name];
    if (!L) return;
    this.maxed = null;
    this.root = this.normalize(L.make());
    // views the layout leaves out go to its largest tile, behind its tabs
    const shown = new Set(leaves(this.root).flatMap(l => l.tabs));
    const missing = Object.keys(this.o.views).filter(v => !shown.has(v));
    if (missing.length) leaves(this.root).sort((a, b) => b.size - a.size)[0].tabs.push(...missing);
    this.save();
    this.build();
  }

  // ---------- gutters ----------
  gutter(split: Split, i: number): HTMLElement {
    const g = document.createElement('div');
    const row = split.dir === 'row';
    g.className = 'gutter ' + split.dir;
    g.tabIndex = 0;
    g.title = 'Drag to resize';
    g.addEventListener('pointerdown', e => {
      e.preventDefault();
      const a = split.children[i];
      const b = split.children[i + 1];
      const ra = a.el!.getBoundingClientRect();
      const rb = b.el!.getBoundingClientRect();
      const pa = row ? ra.width : ra.height;
      const pb = row ? rb.width : rb.height;
      const total = pa + pb;
      const sizes = a.size + b.size;
      const start = row ? e.clientX : e.clientY;
      document.body.classList.add(row ? 'resizing-x' : 'resizing-y');
      const move = (ev: PointerEvent) => {
        const na = Math.max(120, Math.min(total - 120, pa + (row ? ev.clientX : ev.clientY) - start));
        a.size = (sizes * na) / total;
        b.size = sizes - a.size;
        a.el!.style.flex = `${a.size} 1 0`;
        b.el!.style.flex = `${b.size} 1 0`;
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        document.body.classList.remove('resizing-x', 'resizing-y');
        this.save();
        this.o.onUserChange?.(true);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    g.addEventListener('keydown', e => {
      const step = ({ ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 } as Record<string, number>)[e.key];
      if (!step) return;
      e.preventDefault();
      const a = split.children[i];
      const b = split.children[i + 1];
      const d = (a.size + b.size) * 0.04 * step;
      if (a.size + d > 0.05 && b.size - d > 0.05) {
        a.size += d;
        b.size -= d;
        a.el!.style.flex = `${a.size} 1 0`;
        b.el!.style.flex = `${b.size} 1 0`;
        this.save();
      }
    });
    return g;
  }

  // ---------- dragging tabs ----------
  target(x: number, y: number): Target | null {
    const d = this.drag!;
    const el = document.elementFromPoint(x, y);
    const tEl = el?.closest<HTMLElement>('.tile[data-tile]');
    if (!el || !tEl) return null;
    const t = this.tiles.get(tEl.dataset.tile!);
    if (!t) return null;
    const strip = el.closest('.dstrip');
    if (strip) {
      const tabs = [...strip.querySelectorAll('.dtab')];
      let index = tabs.length;
      for (let k = 0; k < tabs.length; k++) {
        const r = tabs[k].getBoundingClientRect();
        if (x < r.left + r.width / 2) {
          index = k;
          break;
        }
      }
      const sr = strip.getBoundingClientRect();
      const at = index < tabs.length ? tabs[index].getBoundingClientRect().left : tabs.length ? tabs[tabs.length - 1].getBoundingClientRect().right : sr.left + 4;
      return { kind: 'tab', tile: t, index, rect: { left: at - 1, top: sr.top + 4, width: 2, height: sr.height - 8 }, marker: true };
    }
    const r = tEl.getBoundingClientRect();
    const fx = (x - r.left) / r.width;
    const fy = (y - r.top) / r.height;
    const edges = ([['left', fx], ['right', 1 - fx], ['top', fy], ['bottom', 1 - fy]] as const).slice().sort((a, b) => a[1] - b[1]);
    const lone = t === d.from && t.tabs.length === 1;
    if (edges[0][1] < 0.25 && !lone) {
      const side = edges[0][0];
      const rect =
        side === 'left'
          ? { left: r.left, top: r.top, width: r.width / 2, height: r.height }
          : side === 'right'
            ? { left: r.left + r.width / 2, top: r.top, width: r.width / 2, height: r.height }
            : side === 'top'
              ? { left: r.left, top: r.top, width: r.width, height: r.height / 2 }
              : { left: r.left, top: r.top + r.height / 2, width: r.width, height: r.height / 2 };
      return { kind: 'split', side, tile: t, rect, label: SIDES[side] };
    }
    if (t === d.from) return null;
    return { kind: 'center', tile: t, rect: { left: r.left, top: r.top, width: r.width, height: r.height }, label: 'Move into this tile' };
  }
  showHint(tg: Target | null): void {
    let h = document.querySelector<HTMLElement>('.drop-hint');
    if (!tg) {
      if (h) h.style.display = 'none';
      return;
    }
    if (!h) {
      h = document.createElement('div');
      h.className = 'drop-hint';
      document.body.appendChild(h);
    }
    h.style.display = '';
    h.classList.toggle('marker', !!tg.marker);
    Object.assign(h.style, { left: tg.rect.left + 'px', top: tg.rect.top + 'px', width: tg.rect.width + 'px', height: tg.rect.height + 'px' });
    h.innerHTML = tg.label ? `<span>${esc(tg.label)}</span>` : '';
  }
  dropOn(tg: Target | null): void {
    const d = this.drag!;
    const view = d.view;
    const from = d.from;
    if (!tg || !this.root) return;
    const fromIndex = from.tabs.indexOf(view);
    if (tg.kind === 'tab') {
      let index = tg.index!;
      if (tg.tile === from && fromIndex < index) index--;
      from.tabs.splice(fromIndex, 1);
      tg.tile.tabs.splice(index, 0, view);
      tg.tile.active = view;
    } else if (tg.kind === 'center') {
      from.tabs.splice(fromIndex, 1);
      tg.tile.tabs.push(view);
      tg.tile.active = view;
    } else {
      from.tabs.splice(fromIndex, 1);
      if (from.active === view) from.active = from.tabs[0];
      const fresh: Tile = { type: 'tile', tabs: [view], active: view, size: 1 };
      const t = tg.tile;
      const dir = tg.side === 'left' || tg.side === 'right' ? 'row' : 'col';
      const before = tg.side === 'left' || tg.side === 'top';
      const parent = parentOf(this.root, t);
      if (parent && parent.dir === dir) {
        const k = parent.children.indexOf(t);
        t.size /= 2;
        fresh.size = t.size;
        parent.children.splice(before ? k : k + 1, 0, fresh);
      } else {
        const split: Split = { type: 'split', dir, size: t.size, children: before ? [fresh, t] : [t, fresh] };
        t.size = 1;
        fresh.size = 1;
        if (parent) parent.children[parent.children.indexOf(t)] = split;
        else this.root = split;
      }
    }
    if (from.active === view && from.tabs.length) from.active = from.tabs[0];
    this.maxed = null;
    this.root = this.normalize(this.root);
    this.save();
    this.o.onUserChange?.(true);
    this.build();
  }
  listen(): void {
    document.addEventListener('pointerdown', e => {
      const lbl = (e.target as Element).closest?.('.dtab .lbl');
      if (!lbl || this.narrow || e.button !== 0) return;
      const tile = this.tiles.get(lbl.closest<HTMLElement>('.tile')!.dataset.tile!)!;
      this.drag = { view: lbl.closest<HTMLElement>('.dtab')!.dataset.view!, from: tile, x0: e.clientX, y0: e.clientY, started: false, tg: null };
      const move = (ev: PointerEvent) => {
        const d = this.drag;
        if (!d) return;
        if (!d.started) {
          if (Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < 6) return;
          d.started = true;
          document.body.classList.add('dragging-view');
          const gh = document.createElement('div');
          gh.className = 'drag-ghost';
          gh.innerHTML = `${esc((this.o.views[d.view] ?? { title: d.view }).title)} <small>onto a tab strip, a tile, or an edge</small>`;
          document.body.appendChild(gh);
          d.ghost = gh;
        }
        d.ghost!.style.left = ev.clientX + 12 + 'px';
        d.ghost!.style.top = ev.clientY + 12 + 'px';
        d.tg = this.target(ev.clientX, ev.clientY);
        this.showHint(d.tg);
      };
      const end = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        const d = this.drag;
        this.drag = null;
        if (!d) return;
        document.body.classList.remove('dragging-view');
        d.ghost?.remove();
        this.showHint(null);
        if (d.started) {
          this.suppressClick = true;
          setTimeout(() => (this.suppressClick = false), 0);
          if (ev.type === 'pointerup') {
            this.drag = d;
            this.dropOn(d.tg);
            this.drag = null;
          }
        }
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && this.drag) {
        const d = this.drag;
        this.drag = null;
        document.body.classList.remove('dragging-view');
        d.ghost?.remove();
        this.showHint(null);
        this.suppressClick = true;
        setTimeout(() => (this.suppressClick = false), 0);
      }
    });
    document.addEventListener(
      'click',
      e => {
        if (this.suppressClick) {
          e.stopPropagation();
          return;
        }
        const target = e.target as Element;
        const close = target.closest<HTMLElement>('[data-close]');
        if (close && close.closest('.dstrip')) {
          const t = this.tiles.get(close.closest<HTMLElement>('.tile')!.dataset.tile!)!;
          const v = close.dataset.close!;
          t.tabs = t.tabs.filter(x => x !== v);
          this.root = this.normalize(this.root);
          this.save();
          this.o.onUserChange?.(true);
          this.build();
          toast(`Closed ${(this.o.views[v] ?? { title: v }).title}. + in any tile adds it back.`);
          return;
        }
        const act = target.closest<HTMLElement>('.tabact[data-act]');
        if (act && act.closest('.dstrip')) {
          const t = this.tiles.get(act.closest<HTMLElement>('.tile')!.dataset.tile!)!;
          if (act.dataset.act === 'max') {
            this.maxed = this.maxed === t.id ? null : t.id!;
            this.build();
            return;
          }
          if (act.dataset.act === 'add') {
            this.addMenu(act, t);
            e.stopPropagation();
            return;
          }
        }
        const pick = target.closest<HTMLElement>('[data-addview]');
        if (pick) {
          const m = pick.closest<HTMLElement>('.menu')!;
          const t = this.tiles.get(m.dataset.tile!)!;
          const v = pick.dataset.addview!;
          m.remove();
          const other = this.where(v);
          if (other === t) {
            this.open(v);
            return;
          }
          if (other) other.tabs = other.tabs.filter(x => x !== v);
          t.tabs.push(v);
          t.active = v;
          this.root = this.normalize(this.root);
          this.save();
          this.build();
          return;
        }
        const tab = target.closest<HTMLElement>('.dtab');
        if (tab && !target.closest('[data-close]')) {
          if (this.o.onOpen) this.o.onOpen(tab.dataset.view!);
          else this.open(tab.dataset.view!);
          return;
        }
        if (!target.closest('.menu.addview')) document.querySelectorAll('.menu.addview').forEach(m => m.remove());
      },
      true,
    );
  }
  addMenu(btn: HTMLElement, t: Tile): void {
    document.querySelectorAll('.menu.addview').forEach(m => m.remove());
    const m = document.createElement('div');
    m.className = 'menu floating addview';
    m.dataset.tile = t.id;
    const shown = new Set([...this.tiles.values()].flatMap(x => x.tabs));
    const every = Object.keys(this.o.views);
    const hidden = every.filter(v => !shown.has(v));
    const elsewhere = every.filter(v => shown.has(v) && !t.tabs.includes(v));
    m.innerHTML = `<div class="mh">Add a view to this tile</div>${hidden.map(v => `<button data-addview="${esc(v)}"><span class="t">${esc(this.o.views[v].title)}</span><small>closed</small></button>`).join('') || '<p class="note">Every view is open somewhere.</p>'}${elsewhere.length ? `<hr><div class="mh">Move here from another tile</div>${elsewhere.map(v => `<button data-addview="${esc(v)}"><span class="t">${esc(this.o.views[v].title)}</span></button>`).join('')}` : ''}`;
    document.body.appendChild(m);
    const r = btn.getBoundingClientRect();
    m.style.top = r.bottom + 4 + 'px';
    m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth)) + 'px';
  }
  layoutMenu(btn: HTMLElement): void {
    const old = document.querySelector('.menu.layoutpick');
    if (old) {
      old.remove();
      return;
    }
    const m = document.createElement('div');
    m.className = 'menu floating layouts layoutpick';
    m.innerHTML = `<div class="mh">Layouts <small>drag tabs to make your own; it is kept in this browser</small></div>${Object.entries(this.o.layouts)
      .map(([k, L]) => `<button data-layout="${esc(k)}"><span class="t">${esc(L.title)}</span><small>${esc(L.about)}</small></button>`)
      .join('')}`;
    document.body.appendChild(m);
    const r = btn.getBoundingClientRect();
    m.style.top = r.bottom + 6 + 'px';
    m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth)) + 'px';
    m.addEventListener('click', e => {
      const b = (e.target as Element).closest<HTMLElement>('[data-layout]');
      if (b) {
        m.remove();
        this.applyLayout(b.dataset.layout!);
        this.o.onUserChange?.(false);
      }
    });
    setTimeout(() =>
      document.addEventListener('click', function off(ev) {
        if (!(ev.target as Element).closest('.layoutpick') && ev.target !== btn) {
          m.remove();
          document.removeEventListener('click', off);
        }
      }),
    );
  }
}
