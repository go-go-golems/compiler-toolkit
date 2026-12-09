// 03-capture-math-program.ts — capture apps/js/test/math-program.js under node 22.23.5, as tools/capture-corpus.ts
// captures corpus programs: beside it, the listing of its functions (math-program.listing) and what it printed
// (math-program.stdout), which math.test.ts's whole-program test compiles and compares with. The program lives in
// test/ rather than corpus/, so that the corpus-wide tests do not take it up before the coordinating agent does.
//
// Usage: node --conditions=ctk-source scripts/03-capture-math-program.ts   (needs node 22.23.5: capture.ts finds it)
import { writeFileSync } from 'node:fs';
import { capture, programListing } from '../../../../../../apps/js/src/index.ts';

const file = new URL('../../../../../../apps/js/test/math-program.js', import.meta.url).pathname;
const c = capture(file);
if (c.status !== 0) throw new Error(`node exited with ${c.status}: ${c.stderr}`);
const base = file.slice(0, -3);
writeFileSync(`${base}.listing`, programListing(c.listing, `test/math-program.js under node 22.23.5; made by CTK-JS-004's scripts/03-capture-math-program.ts`));
writeFileSync(`${base}.stdout`, c.stdout);
console.log(`math-program.js: ${c.stdout.split('\n').length - 1} lines of output`);
