// ign-run.ts — the `ign` build of a JS workload (../js.ts): the program's captured listing on apps/js's ign interpreter,
// in this process (`node --conditions=ctk-source ign-run.ts PROGRAM.listing PROGRAM.js`). It prints what the program
// prints, and on standard error `run_ns <ns>`: the time of the program's run alone, after the import and translation.
import { readFileSync } from 'node:fs';
import { HostRuntime, importProgram, translate } from '@go-go-golems/ctk-js';

const [listing, source] = process.argv.slice(2);
const { module, skipped } = translate(importProgram(readFileSync(listing!, 'latin1'), readFileSync(source!, 'utf8')));
if (skipped.length) throw new Error(`not translated: ${skipped.map(s => s.error.message).join('; ')}`);
const rt = new HostRuntime(module);
const t0 = process.hrtime.bigint();
rt.runMain(text => process.stdout.write(text));
process.stderr.write(`run_ns ${process.hrtime.bigint() - t0}\n`);
