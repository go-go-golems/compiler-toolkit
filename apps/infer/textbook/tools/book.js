#!/usr/bin/env node
// tools/book.js: run the shared textbook harness (os/textbook/harness) on this book.
//   node tools/book.js paste [chapter …]     figures and code listings into the chapters
//   node tools/book.js check [--figs] [chapter …]
//   node tools/book.js run sketches/NN/x.js [--steps 0,3 --param k=v]
//   node tools/book.js claims [12 …]         every checks/*.js, or those of some chapters
//   node tools/book.js pdf                   the printed edition (after build.js)
const { spawnSync } = require('child_process'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), H = path.resolve(ROOT, '../../../os/textbook/harness');
process.env.BOOK_ROOT = ROOT; process.chdir(ROOT);
const [cmd, ...args] = process.argv.slice(2);
const node = (...a) => { const r = spawnSync(process.execPath, a, { stdio: 'inherit' }); if (r.status) process.exitCode = 1; };
const chapters = () => { const given = args.filter((a) => !a.startsWith('--')); return given.length ? given : fs.readdirSync('chapters').filter((f) => f.endsWith('.md')).map((f) => 'chapters/' + f); };
// <!-- code:lib/x.js#name --> is followed by the lines between //#region name and //#endregion in that file
function region(ref) {
  const [file, name] = ref.split('#'), src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  if (!name) return src.trim();
  const m = src.match(new RegExp(`^[ \\t]*//#region ${name}[ \\t]*\\n([\\s\\S]*?)^[ \\t]*//#endregion`, 'm'));
  if (!m) throw new Error(`no region ${ref}`);
  const lines = m[1].replace(/\s+$/, '').split('\n'), pad = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return lines.map((l) => l.slice(pad)).join('\n');
}
const pasteCode = (md) => md.replace(/^<!--\s*code:([\w./#-]+)\s*-->\n(?:\n*```js\n[\s\S]*?\n?```\n)?/gm, (_, ref) => `<!-- code:${ref} -->\n\`\`\`js\n${region(ref)}\n\`\`\`\n`);
if (cmd === 'paste') { for (const f of chapters()) fs.writeFileSync(f, pasteCode(fs.readFileSync(f, 'utf8'))); node(path.join(H, 'figs.js'), ...chapters()); }
else if (cmd === 'check') {
  for (const f of chapters()) { const md = fs.readFileSync(f, 'utf8'); if (pasteCode(md) !== md) { console.log(`${f}: error: a listing differs from its source; run tools/book.js paste`); process.exitCode = 1; } }
  node(path.join(H, 'check.js'), ...args);
}
else if (cmd === 'run') node(path.join(H, 'run.js'), ...args);
else if (cmd === 'claims') for (const f of fs.readdirSync('checks').sort().filter((f) => !args.length || args.some((a) => f.startsWith(a)))) node('-r', path.join(H, 'book-require.js'), 'checks/' + f);
else if (cmd === 'pdf') {                          // dist/print/book.pdf, by the shared exporter (two passes and stamped folios)
  const X = path.resolve(ROOT, '../../../os/textbook/exporter'); node(path.join(X, 'book-print.mjs')); if (!process.exitCode) node(path.join(X, 'pdf.mjs'), 'dist/print/print.html', 'dist/print/manifest.json', 'dist/print/book.pdf');
}
else { console.error('paste | check | run | claims | pdf'); process.exit(2); }
module.exports = { region };
