// Resolved relative to src by bundle.mjs. The only host input is the script.
import { compileSource } from './front/generate.ts';
import { translate } from './translate.ts';
import { compileWhole } from './whole.ts';
import { compileMid } from '@go-go-golems/ctk-backend';

function frontend() {
  const { program, refused } = compileSource(readStdin());
  for (const r of refused) console.error('source', r.fn, r.error.message);
  console.error('translating', program.functions.size);
  const { module, skipped } = translate(program);
  for (const r of skipped) console.error('translation', r.fn, r.error.message);
  return module;
}

function lower() {
  const module = frontend();
  console.error('lowering', module.fns.length);
  const p = compileWhole(module, { ics: false });
  for (const [fn, why] of p.rejected) console.error('lowering', fn, why);
  if (!p.compiled.includes('main')) throw new Error('missing entry function');
  return { shell: p.shell, ir: p.ir };
}

try {
  const { shell, ir } = lower();
  console.error('emitting x64');
  console.log(compileMid(shell, ir, { target: 'x64', opt: false, importsThrow: false }).asm);
} catch (e) {
  console.error('compilation failed:', String(e));
}
