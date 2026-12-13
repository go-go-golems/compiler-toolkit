import ts from 'typescript';

const source = [
  'interface Item { price: number; count?: number }',
  'export const total = (items: Item[]): number =>',
  '  items.reduce((n, x) => n + x.price * (x.count ?? 1), 0);',
].join('\n');
const result = ts.transpileModule(source, {
  fileName: 'catalog.ts',
  compilerOptions: { target: ts.ScriptTarget.ES2018, module: ts.ModuleKind.ESNext },
  reportDiagnostics: true,
});
console.log(result.outputText);
console.log(JSON.stringify(result.diagnostics.map(d => d.code)));
