#!/usr/bin/env node
// harness/figs.js — regenerate the figures of a chapter: each "<!-- fig:SLUG/NAME -->" line is followed by the svg that
// figs/SLUG/NAME.js prints, pasted into the chapter so that the markdown stays self-contained.
//   node harness/figs.js chapters/01-virtual.md
require('./book-require.js');
const fs = require('fs'), path = require('path');
const ROOT = process.env.BOOK_ROOT || path.resolve(__dirname, '..');   // another book may share this harness
for (const file of process.argv.slice(2)) {
  let md = fs.readFileSync(file, 'utf8'), n = 0;
  md = md.replace(/^<!--\s*fig:([\w/-]+)\s*-->\n(?:\n*```svg\n(?:[\s\S]*?\n)??```\n)?/gm, (all, id) => {
    const gen = require(path.join(ROOT, 'figs', id + '.js'));
    const svg = (typeof gen === 'function' ? gen() : gen.svg()).trim();
    n++; return `<!-- fig:${id} -->\n\`\`\`svg\n${svg}\n\`\`\`\n`;
  });
  fs.writeFileSync(file, md);
  console.log(`${file}: ${n} figures pasted`);
}
