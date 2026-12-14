// Invoke from a scratch directory with mermaid 11 and jsdom 24 installed.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
const local = createRequire(resolve('package.json'));
const { JSDOM } = local('jsdom');
globalThis.window = new JSDOM().window;
globalThis.document = window.document;
const {default:mermaid} = await import(local.resolve('mermaid'));
const content = readFileSync(process.argv[2],'utf8');
const fence = String.fromCharCode(96).repeat(3);
for (const block of content.split(fence).filter(s => s.startsWith('mermaid\n'))) {
  const result = await mermaid.parse(block.slice('mermaid\n'.length));
  console.log(result.diagramType);
}
