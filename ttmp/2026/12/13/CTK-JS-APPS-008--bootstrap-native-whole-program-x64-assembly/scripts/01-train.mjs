import { join } from 'node:path';
import { train, input } from '../../CTK-JS-APPS-007--generate-whole-program-mid-in-native-ctk-js/scripts/train.mjs';

const entry = `
import { compileSource } from './front/generate.ts';
import { translate } from './translate.ts';
import { compileWhole } from './whole.ts';
import { compileMid } from '@go-go-golems/ctk-backend';
const { program, refused } = compileSource(${JSON.stringify(input)});
const { module, skipped } = translate(program);
if (refused.length || skipped.length) throw new Error('compiler skipped a function');
const p = compileWhole(module, {ics:false});
if (p.rejected.size || !p.compiled.includes('twice') || !p.compiled.includes('main')) throw new Error('expected both functions');
const target = compileMid(p.shell, p.ir, {target:'x64', opt:false, importsThrow:false});
console.log(target.asm);
`;
await train(join(import.meta.dirname, 'work'), entry);
