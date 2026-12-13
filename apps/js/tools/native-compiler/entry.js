// Resolved relative to src by bundle.mjs. The only host input is the script.
import { compileTree, parseProgram } from './front/generate.ts';
import { outlineInitializers } from './front/outline.ts';
import { streamProgram } from './whole/stream.ts';
import { streamX64 } from '@go-go-golems/ctk-backend';

try {
  const { program, refused } = compileTree(outlineInitializers(parseProgram(readStdin())));
  for (const r of refused) console.error('source', r.fn, r.error.message);
  console.error('compiling', program.functions.size, 'functions');
  streamProgram(program, (shell, ir) => streamX64(shell, ir, text => console.log(text)),
    (fn, why) => console.error('lowering', fn, why));
  console.log('# ctk-js complete');
} catch (e) {
  console.error('compilation failed:', String(e));
}
