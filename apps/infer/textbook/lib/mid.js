// lib/mid.js: the lower part of compiler-toolkit, from its machine-level IR to WebAssembly. In the page it is window.CTKMID; in node the same bundle is read from lib/mid.bundle.js.
if (typeof window !== 'undefined' && window.CTKMID) module.exports = window.CTKMID;
else { const src = require('fs').readFileSync(require('path').join(__dirname, 'mid.bundle.js'), 'utf8'); module.exports = new Function(src + '\n;return CTKMID;')(); }
