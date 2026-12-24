// How many of the 210 rows of the conformance table are right, and which are not.
// From apps/prolog: node --conditions=ctk-source --stack-size=4000 <this file> [mid|wasm|native] [none]
const app = new URL('../../../../../../apps/prolog/', import.meta.url).href;
const { ask } = await import(app + 'test/conform.ts'), { Prolog } = await import(app + 'test/reference.ts');
const engine = process.argv[2] ?? 'wasm', plan = process.argv[3] === 'none' ? false : undefined, wrong = [];
for (const { program = '', goal, expect } of Prolog.TABLE) {
  const { got } = ask(program, goal, { engine, plan });
  if (got !== expect) wrong.push(`${goal} | want ${expect} | got ${got.slice(0, 200)}`);
}
console.log(`${Prolog.TABLE.length - wrong.length} of ${Prolog.TABLE.length} on ${engine}\n${wrong.join('\n')}`);
