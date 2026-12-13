import { join } from 'node:path';
import { train, input } from './train.mjs';

const entry = `
import { compileSource } from './front/generate.ts';
import { translate } from './translate.ts';
import { compileWhole } from './whole.ts';
import { writeMid } from '@go-go-golems/ctk-mid';
const { program, refused } = compileSource(${JSON.stringify(input)});
const { module, skipped } = translate(program);
if (refused.length || skipped.length) throw new Error('compiler skipped a function');
const p = compileWhole(module, {ics:false});
if (p.rejected.size || !p.compiled.includes('twice') || !p.compiled.includes('main')) throw new Error('expected both functions');
console.log(writeMid(p.shell, p.ir));
`;
await train(join(import.meta.dirname, 'work'), entry);
