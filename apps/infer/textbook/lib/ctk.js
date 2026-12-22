// lib/ctk.js: compiler-toolkit. In the page it is window.CTK; in node the same bundle is read from lib/ctk.bundle.js.
if (typeof window !== 'undefined' && window.CTK) module.exports = window.CTK;
else { const src = require('fs').readFileSync(require('path').join(__dirname, 'ctk.bundle.js'), 'utf8'); module.exports = new Function(src + '\n;return CTK;')(); }
