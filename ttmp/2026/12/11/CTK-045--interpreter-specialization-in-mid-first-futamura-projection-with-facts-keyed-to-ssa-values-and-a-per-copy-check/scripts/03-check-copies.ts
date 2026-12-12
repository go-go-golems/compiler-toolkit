import { readFileSync } from 'node:fs';
import { compileProgram } from '@go-go-golems/ctk-c';
import { fileResolver } from '@go-go-golems/ctk-c/resolve';
import { checkCopies, checkFacts } from '@go-go-golems/ctk-mid';
const file = process.argv[2];
const r = compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], {
  resolve: fileResolver([]),
  onSpecialized: (rep, ir, wasm) => {
    for (const s of rep.specialized) {
      const t0 = Date.now();
      const c = checkCopies(ir as any, s, wasm, {});
      console.log('copies', c.copies, 'states', c.states, 'failures', c.failures.slice(0, 5), Date.now() - t0, 'ms');
      console.log('facts', checkFacts(s.refines));
    }
  },
});
