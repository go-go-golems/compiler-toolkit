// The examples of the README and the guides, run against the code; those of Mid's computed goto too, which use the
// interpreters made here (Mid's own tests have no backend). Each `##` section is one program: its ```js blocks in
// order, after the blocks marked `// used in the rest of this guide` that come before it. A ```text block says what the
// ```js block before it prints.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { format } from 'node:util';
import * as toolkit from '@go-go-golems/compiler-toolkit';
import * as mid from '@go-go-golems/ctk-mid';
import * as rv32 from '@go-go-golems/ctk-backend/rv32';
import * as wasm from '@go-go-golems/ctk-backend/wasm';
import * as run from '@go-go-golems/ctk-run';
import * as instance from '@go-go-golems/ctk-run/instance';
import * as meaning from '@go-go-golems/ctk-meaning';
import * as code from '../src/code.ts';
import * as machine from '../src/machine.ts';
import * as ranges from '../src/ranges.ts';
import * as symbolic from '../src/symbolic.ts';
import * as term from '../src/term.ts';
import * as dsp from './dsp.ts';

const PACKAGES: Record<string, object> = {
  '@go-go-golems/compiler-toolkit': toolkit,
  '@go-go-golems/ctk-mid': mid,
  '@go-go-golems/ctk-backend/rv32': rv32,
  '@go-go-golems/ctk-backend/wasm': wasm,
  '@go-go-golems/ctk-run': run,
  '@go-go-golems/ctk-run/instance': instance,
  '@go-go-golems/ctk-meaning': meaning,
  'node:assert/strict': { default: assert },
  '../src/ranges.ts': ranges,
  '../src/symbolic.ts': symbolic,
  '../src/term.ts': term,
  '../test/dsp.ts': dsp,
  './packages/meaning/src/code.ts': code,
  './packages/meaning/src/machine.ts': machine,
};
const SHARED = '// used in the rest of this guide\n';

/** an example's code as the body of a function: its imports come from the table above */
const body = (code: string): string =>
  code.replace(/^import (\w+|\{[^}]*\}) from '([^']+)';$/gm, (_, names: string, from: string) => {
    const what = names[0] === '{' ? names.replace(/ as /g, ': ') : `{ default: ${names} }`;
    return `const ${what} = PACKAGES[${JSON.stringify(from)}];`;
  });

for (const file of ['README.md', 'docs/guide.md', 'docs/implementation.md', '../mid/docs/computed-goto.md', '../mid/docs/computed-goto-implementation.md']) {
  const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), shared: string[] = [];
  for (const section of text.split(/^(?=## )/m)) {
    const title = section.slice(0, section.indexOf('\n')).replace(/^#+ /, ''), blocks = [...section.matchAll(/^```(js|text)\n(.*?)^```$/gms)];
    const code = blocks.filter(b => b[1] === 'js').map(b => b[2]);
    if (!code.length) continue;
    const program = [...shared, ...code.map(c => `${body(c)}\nPRINTED.push('');`)].join('\n');
    test(`${file}: ${title}`, () => {
      const printed: string[] = [''], console = { log: (...xs: unknown[]) => void (printed[printed.length - 1] += `${format(...xs)}\n`) };
      new Function('PACKAGES', 'PRINTED', 'console', program)(PACKAGES, printed, console);
      const says = blocks.flatMap((b, i) => (b[1] === 'text' ? [] : [blocks[i + 1]?.[1] === 'text' ? blocks[i + 1][2] : '']));
      code.forEach((c, i) => assert.equal(printed[i], says[i], `what this prints:\n${c}`));
    });
    shared.push(...code.filter(c => c.startsWith(SHARED)).map(body));
  }
}
