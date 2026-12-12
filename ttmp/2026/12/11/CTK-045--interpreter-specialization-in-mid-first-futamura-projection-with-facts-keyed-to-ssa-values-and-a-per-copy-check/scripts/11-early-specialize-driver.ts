// CTK-045: the first specialization driver (step 1), superseded by 02-print-specialized.ts; kept as it was run.
import { readFileSync } from 'node:fs';
import { compileProgram } from '@go-go-golems/ctk-c';
import { fileResolver, INCLUDE_DIR } from '@go-go-golems/ctk-c/resolve';
const file = process.argv[2];
const r = compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], {
  resolve: fileResolver([], { system: [INCLUDE_DIR] }), optimize: process.env.OPT !== '0',
  onSpecialized: (rep, ir) => { console.log(JSON.stringify(rep.refused)); for (const s of rep.specialized) console.log('nodes', s.nodes.length, 'keys', s.keys.length, 'leaders', s.leaders, 'refines', s.refines.length); if (process.env.RAW) console.log(String(ir.fn('sum'))); },
});
console.log(r.warnings.join('\n'));
console.log(String(r.program.ir.fn('sum')));
