#!/usr/bin/env node
// 03-copy-corpus.mjs — copy the workbench's Typed corpus into apps/typed/corpus: every project of corpus/projects (its
// .typed sources, project.json and notes.md; not its scripts or fixtures) and the Candela gallery (its five .typed files
// in app.json's order, with a project.json that names them, derives the inputs from the program and asks for O2).
//
// usage: node 03-copy-corpus.mjs <workbench checkout> <apps/typed/corpus>
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const [wb, out] = process.argv.slice(2);
if (!wb || !out) throw new Error('usage: 03-copy-corpus.mjs <workbench> <out>');
const projects = join(wb, 'corpus/projects');
let files = 0;
for (const id of readdirSync(projects).sort()) {
  const from = join(projects, id);
  if (!existsSync(join(from, 'project.json'))) continue;
  mkdirSync(join(out, id), { recursive: true });
  for (const f of readdirSync(from))
    if (f.endsWith('.typed') || f === 'project.json' || f === 'notes.md') {
      copyFileSync(join(from, f), join(out, id, f));
      files++;
    }
}
const gallery = join(wb, 'corpus/candela-gallery');
const vendor = JSON.parse(readFileSync(join(gallery, 'VENDOR.json'), 'utf8'));
mkdirSync(join(out, 'candela'), { recursive: true });
for (const f of vendor.sources) {
  copyFileSync(join(gallery, f), join(out, 'candela', f));
  files++;
}
writeFileSync(
  join(out, 'candela', 'project.json'),
  JSON.stringify(
    {
      title: 'Candela gallery',
      about: [
        "Candela's path-tracing kernel and the gallery's 18 scene sections as Typed source",
        `(ds-js-os ${vendor.commit.slice(0, 7)}, through the compiler workbench's corpus/candela-gallery).`,
      ],
      sources: vendor.sources,
      pipeline: 'O2',
      inputsFrom: 'candela',
    },
    null,
    2,
  ) + '\n',
);
console.log(`copied ${files} files into ${out}`);
