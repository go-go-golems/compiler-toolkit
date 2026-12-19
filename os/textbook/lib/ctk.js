// lib/ctk.js — compiler-toolkit's WebAssembly front end, the Mid IR and its runtime, bundled for the browser
// (tools/ctk-entry.ts, built with esbuild from github.com/go-go-golems/compiler-toolkit). In the reader this is
// window.CTK; in node the bundle is loaded from lib/ctk.bundle.js. Exports: lift(bytes) → { module, ir }, mid, tk,
// verifyMid, profileMid, readProfile, profileText, instantiate.
if (typeof window !== 'undefined' && window.CTK) module.exports = window.CTK;
else { const src = require('fs').readFileSync(require('path').join(__dirname, 'ctk.bundle.js'), 'utf8'); module.exports = new Function(src + '\n;return CTK;')(); }
