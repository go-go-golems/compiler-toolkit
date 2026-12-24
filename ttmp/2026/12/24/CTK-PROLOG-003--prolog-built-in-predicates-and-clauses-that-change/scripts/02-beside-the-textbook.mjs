// Runs the goals of 02-goals.txt here and on the textbook's machine, and prints both where they differ.
// From apps/prolog: node --conditions=ctk-source --stack-size=4000 <this file> [plain|stress] [goals.txt]
import { readFileSync } from 'node:fs';
const app = new URL('../../../../../../apps/prolog/', import.meta.url).href;
const { ask } = await import(app + 'test/conform.ts'), { Prolog } = await import(app + 'test/reference.ts');
const [mode = 'plain', file = new URL('02-goals.txt', import.meta.url)] = process.argv.slice(2), theirs = Prolog.runner();
const compile = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, sideBytes: 1 << 18, ...mode === 'stress' ? { collect: 'stress' } : {} };
for (const goal of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
  const ours = ask('', goal, { compile }).got;
  let want;
  try { want = theirs('', goal); } catch (e) { want = String(e.message).slice(0, 80); }
  console.log(`${goal} => ${ours}${ours === want ? '' : `   | the textbook: ${want}`}`);
}
