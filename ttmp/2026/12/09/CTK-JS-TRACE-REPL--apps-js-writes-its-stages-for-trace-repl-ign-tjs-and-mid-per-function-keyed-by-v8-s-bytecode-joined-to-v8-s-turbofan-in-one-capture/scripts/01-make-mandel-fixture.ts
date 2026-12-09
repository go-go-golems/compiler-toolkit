// 01-make-mandel-fixture.ts — capture programs of apps/js/test/fixtures/trace-repl/ and keep, beside each, the
// program's listing and what it printed, as `npm run corpus` does for corpus/. Needs node v22.23.5 (capture.ts finds
// it). mandel-900.js is a copy of trace-repl's pkg/v8/testdata/mandel-900.js (its capture-v8 fixture, variant mandel);
// refused.js holds a function the whole-program compiler refuses.
//   node --conditions=ctk-source ttmp/…/CTK-JS-TRACE-REPL--…/scripts/01-make-mandel-fixture.ts [program.js…]
//   (from the repository root; default: mandel-900.js refused.js)
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NODE_RELEASE, V8_VERSION, capture, programListing } from '../../../../../../apps/js/src/index.ts';

const dir = join(import.meta.dirname, '../../../../../../apps/js/test/fixtures/trace-repl');
const notes: Record<string, string> = {
  'mandel-900.js': "trace-repl's capture-v8 fixture, variant mandel, is of the same program",
  'refused.js': 'a function the whole-program compiler refuses',
};
const programs = process.argv.slice(2);
for (const file of programs.length ? programs : Object.keys(notes)) {
  const c = capture(join(dir, file));
  if (c.status !== 0) throw new Error(`${file}: node exited with ${c.status}: ${c.stderr}`);
  const base = join(dir, file.replace(/\.js$/, ''));
  writeFileSync(`${base}.listing`, programListing(c.listing, `test/fixtures/trace-repl/${file} under node ${NODE_RELEASE} (V8 ${V8_VERSION}); ${notes[file] ?? ''}`));
  writeFileSync(`${base}.stdout`, c.stdout);
  console.log(`${file}: ${c.stdout.trim()}`);
}
