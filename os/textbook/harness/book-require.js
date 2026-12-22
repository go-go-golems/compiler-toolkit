// harness/book-require.js — lets node resolve require('book:lib/x') and require('book:<sketch id>') as the reader does.
const Module = require('module'), path = require('path'), fs = require('fs');
const ROOT = process.env.BOOK_ROOT || path.resolve(__dirname, '..');   // another book may share this harness
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  if (req.startsWith('book:')) {
    const id = req.slice(5);
    const cands = [path.join(ROOT, id + '.js'), path.join(ROOT, 'sketches', id + '.js')];
    for (const c of cands) if (fs.existsSync(c)) return c;
    throw new Error(`book: cannot resolve ${req}`);
  }
  return orig.call(this, req, ...rest);
};
module.exports = { ROOT };
