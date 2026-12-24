// load.js: the globals a check script or a scratch script needs. require('../harness/load.js')(12) loads the shared
// library, the engine files of all chapters up to 12 that exist, and the sketches and playground of chapter 12.
const fs = require('fs'), path = require('path'), vm = require('vm'), R = path.join(__dirname, '..'), pad = (n) => String(n).padStart(2, '0');
module.exports = (n, extra = '') => {
  global.L = require('../lib/logic.js'); global.V = require('../lib/viz.js'); global.Book = require('../lib/book.js');
  const run = (f, tail = '') => vm.runInThisContext(`(function(){${fs.readFileSync(path.join(R, f), 'utf8')}\n${tail}})`, { filename: f })();
  for (let i = 1; i <= (process.env.ALL ? 20 : n); i++) if (process.env.SKIP && process.env.SKIP.split(',').includes(String(i))) continue; else if (fs.existsSync(path.join(R, `lib/${pad(i)}.js`))) run(`lib/${pad(i)}.js`);
  // extra: names defined at the top of the sketch file that a check wants to see, for example 'PROGS, compare'
  if (fs.existsSync(path.join(R, `sketches/${pad(n)}.js`))) run(`sketches/${pad(n)}.js`, extra ? `;globalThis.S={${extra}};` : '');
  if (fs.existsSync(path.join(R, `playgrounds/${pad(n)}.js`))) run(`playgrounds/${pad(n)}.js`);
  return { L, V, Book };
};
