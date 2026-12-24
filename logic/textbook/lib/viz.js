// viz.js: drawing helpers. Everything returns SVG text built from the figure vocabulary (ink, mut, acc, f-*, mono),
// so one function draws a static figure at build time, an interactive in the page and a still in the PDF.
(function (root) {
'use strict';
const n = (x) => Math.round(x * 10) / 10;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const actAttr = (o) => o.act ? ` data-act="${esc(o.act)}"${o.name ? ` data-name="${esc(o.name)}"` : ''}` : '';
const CH = 7.25;                                                    // width of one 12 px monospace character
const cw = (s, size = 12) => String(s).length * CH * size / 12;

const text = (x, y, s, cls = '', o = {}) => `<text x="${n(x)}" y="${n(y)}"${cls && cls.trim() ? ` class="${cls.trim()}"` : ''}${o.a ? ` text-anchor="${o.a}"` : ''}${o.size ? ` font-size="${o.size}"` : ''}${actAttr(o)}>${esc(s)}</text>`;
const code = (x, y, s, cls = '', o = {}) => text(x, y, s, 'mono' + (cls ? ' ' + cls : ''), Object.assign({ size: 12 }, o));
const rect = (x, y, w, h, cls = '', o = {}) => `<rect x="${n(x)}" y="${n(y)}" width="${n(Math.max(0, w))}" height="${n(Math.max(0, h))}" class="${(cls || 'ink').trim()}"${/\bf-/.test(cls) ? '' : ' fill="none"'} stroke-width="${o.sw ?? 1}"${actAttr(o)}/>`;
const line = (x1, y1, x2, y2, cls = 'ink', o = {}) => `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" class="${cls}" stroke-width="${o.sw ?? 1}"${o.arrow ? ` marker-end="url(#${o.arrow === true ? 'ar' : o.arrow})"` : ''}/>`;
const path = (d, cls = 'ink', o = {}) => `<path d="${d}" class="${cls}"${/\bf-/.test(cls) ? '' : ' fill="none"'} stroke-width="${o.sw ?? 1}"${o.arrow ? ` marker-end="url(#${o.arrow === true ? 'ar' : o.arrow})"` : ''}/>`;
const circle = (x, y, r, cls = 'f-ink', o = {}) => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" class="${cls}"${/\bf-/.test(cls) ? '' : ' fill="none"'} stroke-width="${o.sw ?? 1}"${actAttr(o)}/>`;
const defs = '<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="arm" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-mut"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>';
const svg = (h, body, w = 680) => `<svg viewBox="0 0 ${w} ${n(h)}" font-size="11">${body.includes('url(#ar') ? defs : ''}${body}</svg>`;
const label = (x, y, s, cls = 'mut', o = {}) => text(x, y, s, 'lbl ' + cls, o);
const cut = (s, max) => s.length > max ? s.slice(0, Math.max(1, max - 1)) + '…' : s;
const wrap = (s, max) => { const out = []; let cur = ''; for (const w of String(s).split(' ')) { if (cur && (cur + ' ' + w).length > max) { out.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; } if (cur) out.push(cur); return out; };

// a boxed piece of code; returns its svg and its width
const chip = (x, y, s, cls = 'ink', o = {}) => { const w = cw(s, o.size || 12) + 12; return { w, svg: rect(x, y - 13, w, 19, o.fill ? `${o.fill} ${cls}` : `f-paper ${cls}`, { act: o.act, name: o.name || s, sw: o.sw }) + code(x + 6, y, s, o.text || '', { size: o.size, act: o.act }) }; };

/* a tidy tree: give every leaf its width and centre parents over children */
function layout(root, { kids = (d) => d.kids || [], width = () => 40, gapX = 10, gapY = 46, x = 0, y = 0 } = {}) {
  const place = (d, left, depth) => {
    const w = width(d), ks = kids(d), node = { d, depth, w, kids: [] };
    if (!ks.length) { node.x = left + w / 2; node.right = left + w; }
    else {
      let at = left; for (const k of ks) { const c = place(k, at, depth + 1); node.kids.push(c); at = c.right + gapX; }
      const right = at - gapX, mid = (node.kids[0].x + node.kids[node.kids.length - 1].x) / 2;
      node.x = mid; node.right = Math.max(right, mid + w / 2);
      const over = left - (mid - w / 2); if (over > 0) { shift(node, over); }
    }
    node.y = y + depth * gapY; return node;
  };
  const shift = (nd, dx) => { nd.x += dx; if (nd.right !== undefined) nd.right += dx; nd.kids.forEach((k) => shift(k, dx)); };
  const t = place(root, x, 0), all = []; const walk = (nd, p) => { nd.parent = p; all.push(nd); nd.kids.forEach((k) => walk(k, nd)); }; walk(t, null);
  return { root: t, nodes: all, width: Math.max(...all.map((a) => a.right ?? a.x + a.w / 2)) - x, depth: Math.max(...all.map((a) => a.depth)) };
}

/* a directed graph on a circle; edges are strings such as "ab" */
function graph(nodes, edges, { cx, cy, r = 52, size = 11, hot = new Set(), dim = false, act, sel = new Set() } = {}) {
  const v = [...nodes], at = {}; v.forEach((c, i) => { const a = -Math.PI / 2 - Math.PI / v.length * (v.length === 4 ? 1 : 0) + i / v.length * 2 * Math.PI; at[c] = [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
  let s = '';
  for (const e of edges) {
    const [a, b] = [at[e[0]], at[e[1]]], h = hot.has(e), cls = h ? 'acc' : dim ? 'mut' : 'ink', arrow = h ? 'ara' : dim ? 'arm' : 'ar';
    if (e[0] === e[1]) { const dx = (a[0] - cx) / r, dy = (a[1] - cy) / r, px = -dy, py = dx; s += path(`M${n(a[0] + dx * 9 + px * 7)},${n(a[1] + dy * 9 + py * 7)} C${n(a[0] + dx * 34 + px * 20)},${n(a[1] + dy * 34 + py * 20)} ${n(a[0] + dx * 34 - px * 20)},${n(a[1] + dy * 34 - py * 20)} ${n(a[0] + dx * 11 - px * 7)},${n(a[1] + dy * 11 - py * 7)}`, cls, { sw: h ? 1.8 : 1.2, arrow }); continue; }
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy), ux = dx / d, uy = dy / d, two = edges.includes ? [...edges].includes(e[1] + e[0]) : false, o = two ? 4 : 0;
    s += line(a[0] + ux * (size + 1) - uy * o, a[1] + uy * (size + 1) + ux * o, b[0] - ux * (size + 2) - uy * o, b[1] - uy * (size + 2) + ux * o, cls, { sw: h ? 1.8 : 1.2, arrow });
  }
  for (const c of v) s += circle(...at[c], size, `f-paper ${sel.has(c) ? 'acc' : 'ink'}`, { sw: sel.has(c) ? 1.8 : 1.2, act: act && act(c), name: `node ${c}` }) + text(at[c][0], at[c][1] + 4, c, 'b' + (sel.has(c) ? ' acc' : ''), { a: 'middle', size: 12 });
  return s;
}

/* rows × columns of square cells; cell(r, c) gives { cls, t, tcls, act, name } */
function grid(x, y, rows, cols, size, cell, { rl = true, cl = true, rowName, colName } = {}) {
  let s = '', top = '';                                               // cells with a heavy border go on top of their neighbours
  [...cols].forEach((c, j) => { if (cl) s += text(x + j * size + size / 2, y - 5, c, 'mut', { a: 'middle' }); });
  [...rows].forEach((r, i) => {
    if (rl) s += text(x - 6, y + i * size + size / 2 + 4, r, 'mut', { a: 'end' });
    [...cols].forEach((c, j) => { const q = cell(r, c, i, j) || {}; let t = rect(x + j * size, y + i * size, size, size, q.cls || 'f-paper hair', { act: q.act, name: q.name, sw: q.sw }); if (q.t !== undefined && q.t !== '') t += text(x + j * size + size / 2, y + i * size + size / 2 + 4, q.t, q.tcls || '', { a: 'middle', act: q.act }); if (q.sw > 1) top += t; else s += t; });
  });
  s += top;
  if (rowName) s += text(x - 18, y + [...rows].length * size / 2 + 4, rowName, 'mut it', { a: 'end' });
  if (colName) s += text(x + [...cols].length * size / 2, y - 18, colName, 'mut it', { a: 'middle' });
  return s;
}

/* a log-log or linear plot of several series; series = [{ name, pts: [[x, y]], cls, dash }] */
function plot({ x, y, w, h, series, xlab, ylab, xticks, yticks, logx, logy, xmin, xmax, ymin, ymax, mark, labels = true }) {
  const all = series.flatMap((s) => s.pts), fx = logx ? Math.log2 : (v) => v, fy = logy ? Math.log2 : (v) => v;
  xmin ??= Math.min(...all.map((p) => p[0])); xmax ??= Math.max(...all.map((p) => p[0])); ymin ??= logy ? Math.min(...all.map((p) => p[1])) : 0; ymax ??= Math.max(...all.map((p) => p[1]));
  const X = (v) => x + (fx(v) - fx(xmin)) / (fx(xmax) - fx(xmin) || 1) * w, Y = (v) => y + h - (fy(v) - fy(ymin)) / (fy(ymax) - fy(ymin) || 1) * h;
  let s = line(x, y + h, x + w, y + h, 'ink') + line(x, y, x, y + h, 'ink');
  for (const t of xticks || []) s += line(X(t), y + h, X(t), y + h + 4, 'ink') + text(X(t), y + h + 16, t.toLocaleString('en-US'), 'mut', { a: 'middle', size: 10 });
  for (const t of yticks || []) s += line(x, Y(t), x + w, Y(t), 'hair') + text(x - 6, Y(t) + 3.5, t.toLocaleString('en-US'), 'mut', { a: 'end', size: 10 });
  if (xlab) s += text(x + w, y + h + 30, xlab, 'mut', { a: 'end', size: 10 });
  if (ylab) s += text(x - 34, y - 9, ylab, 'mut', { size: 10 });
  if (mark !== undefined) s += line(X(mark), y, X(mark), y + h, 'mut dash');
  const used = [];
  for (const q of series) {
    const pts = q.pts.filter((p) => p[0] >= xmin && p[0] <= xmax && p[1] <= ymax); if (!pts.length) continue;
    s += `<polyline points="${pts.map((p) => `${n(X(p[0]))},${n(Y(p[1]))}`).join(' ')}" fill="none" class="${q.cls || 'ink'}${q.dash ? ' dash' : ''}" stroke-width="${q.sw || 1.6}"/>`;
    if (mark !== undefined) { const p = q.pts.find((r) => r[0] === mark); if (p && p[1] <= ymax) s += circle(X(p[0]), Y(p[1]), 3, /acc/.test(q.cls) ? 'f-acc' : 'f-ink'); }
    if (labels) { const e = pts[pts.length - 1]; let ly = Y(e[1]) + 4; while (used.some((u) => Math.abs(u - ly) < 13)) ly += 13; used.push(ly); s += text(X(e[0]) + 6, ly, q.name, /acc/.test(q.cls) ? 'acc' : /mut/.test(q.cls) ? 'mut' : ''); }
  }
  return s;
}

/* a term as a tree. Constants are plain, compounds bold, variables boxed; opts.pick marks one node. */
function termTree(t, L, { x = 0, y = 0, gapY = 40, gapX = 12, pairs = true, act, pick, follow = false, marks = new Map() } = {}) {
  const conv = (q, p) => { const v = q.type === 'var' && follow ? L.deref(q) : q; if (!pairs && v.type === 'cmp' && v.name === '.' && v.args.length === 2) { const items = []; let r = v; while (r.type === 'cmp' && r.name === '.' && r.args.length === 2) { items.push(r.args[0]); r = r.args[1]; } const end = r.type === 'con' && r.value === '[]'; return { t: v, src: q, p, name: end ? '[ ]' : '[ | ]', kids: [...items, ...(end ? [] : [r])].map((a, i) => conv(a, p + '.' + i)) }; } if (v.type === 'cmp') return { t: v, src: q, p, name: v.name === '.' ? "'.'" : v.name, kids: v.args.map((a, i) => conv(a, p + '.' + i)) }; return { t: v, src: q, p, name: v.type === 'var' ? L.show(v, { deref: false }) : L.show(v), kids: [] }; };
  const lay = layout(conv(t, '0'), { width: (d) => cw(d.name) + 14, gapX, gapY, x, y });
  let s = '';
  for (const nd of lay.nodes) if (nd.parent) s += line(nd.parent.x, nd.parent.y + 6, nd.x, nd.y - 14, 'mut');
  for (const nd of lay.nodes) {
    const d = nd.d, on = pick && (pick === d.p || d.p.startsWith(pick + '.')), v = d.t.type === 'var', m = marks.get(d.t), a = act ? act(d.p) : undefined, w = nd.w;
    s += rect(nd.x - w / 2, nd.y - 13, w, 19, v ? `f-paper ${m || on ? 'acc' : 'ink'}` : on ? 'f-sel' : m ? 'f-sel' : 'f-paper', { act: a, name: d.name, sw: v ? (m ? 1.8 : 1) : 0 }) + code(nd.x, nd.y + 1, d.name, (d.t.type === 'cmp' ? 'b' : '') + (on || m ? ' acc' : ''), { a: 'middle', act: a });
  }
  return { svg: s, nodes: lay.nodes, width: lay.width, height: lay.depth * gapY + 24 };
}

const api = { n, esc, cw, CH, text, code, rect, line, path, circle, svg, defs, label, cut, wrap, chip, layout, graph, grid, plot, termTree };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Viz = api;
})(typeof window !== 'undefined' ? window : globalThis);
