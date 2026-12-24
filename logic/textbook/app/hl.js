// hl.js: a small Prolog highlighter for listings and editors.
(function (root) {
  const e = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const hlProlog = (src) => String(src).replace(/(%[^\n]*)|('(?:[^'\\\n]|\\.)*')|(:-|\?-)|\b(\d+)\b|\b([A-Z_]\w*)\b|([a-z]\w*)|([^])/g, (m, c, q, neck, num, v, a, o) => c ? `<span class="tk-c">${e(c)}</span>` : q ? `<span class="tk-s">${e(q)}</span>` : neck ? `<span class="tk-e">${e(neck)}</span>` : v ? `<span class="tk-k">${e(v)}</span>` : e(m));
  if (typeof module !== 'undefined' && module.exports) module.exports = { hlProlog }; else root.hlProlog = hlProlog;
})(typeof window !== 'undefined' ? window : globalThis);
