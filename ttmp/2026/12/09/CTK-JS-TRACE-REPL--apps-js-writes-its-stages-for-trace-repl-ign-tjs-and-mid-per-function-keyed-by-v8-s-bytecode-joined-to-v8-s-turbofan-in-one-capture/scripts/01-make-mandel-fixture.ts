// 01-make-mandel-fixture.ts — capture apps/js/test/fixtures/trace-repl/mandel-900.js (a copy of trace-repl's
// pkg/v8/testdata/mandel-900.js, the program of its capture-v8 fixture, variant mandel) and keep, beside it, the
// program's listing and what it printed, as `npm run corpus` does for corpus/. Needs node v22.23.5 (capture.ts finds it).
//   node --conditions=ctk-source ttmp/…/CTK-JS-TRACE-REPL--…/scripts/01-make-mandel-fixture.ts   (from the repository root)
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NODE_RELEASE, V8_VERSION, capture, programListing } from '../../../../../../apps/js/src/index.ts';

const dir = join(import.meta.dirname, '../../../../../../apps/js/test/fixtures/trace-repl');
const c = capture(join(dir, 'mandel-900.js'));
if (c.status !== 0) throw new Error(`node exited with ${c.status}: ${c.stderr}`);
const note = `test/fixtures/trace-repl/mandel-900.js under node ${NODE_RELEASE} (V8 ${V8_VERSION}); trace-repl's capture-v8 fixture, variant mandel, is of the same program`;
writeFileSync(join(dir, 'mandel-900.listing'), programListing(c.listing, note));
writeFileSync(join(dir, 'mandel-900.stdout'), c.stdout);
console.log(`mandel-900.js: ${c.stdout.trim()}`);
