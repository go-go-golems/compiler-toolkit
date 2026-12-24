// findall/3 of the textbook's system follows its third argument without an end if that is a list that contains itself. In the copy
// that 00-prototype.sh makes:
//   timeout 5 node --conditions=ctk-source p7/13-reference-endless-list.ts textbook     does not end (exit code 124)
//   node --conditions=ctk-source p7/13-reference-endless-list.ts                        with the adapter of the tests, and the prototype
import { createRequire } from 'node:module';
const goal = 'L = [a|L], catch(findall(_, true, L), error(type_error(E, _), _), true)';
if (process.argv[2] === 'textbook') {
  createRequire(import.meta.url)('@go-go-golems/ctk-logic-textbook/engines')(9);
  const system = new (globalThis as any).Prolog.System({ limit: 20000 });
  system.load(''); console.log(system.ask(goal + '.', { answers: 3 }).end);
} else {
  const { Prolog } = await import('../apps/prolog/test/reference.ts'), { prolog } = await import('../apps/prolog/src/index.ts');
  const system = new Prolog.System({ limit: 20000 }); system.load('');
  console.log('the reference with the adapter:', system.ask(goal + '.', { answers: 3 }).end);                    // stopped: it cannot copy such a term
  console.log('the prototype:', [...prolog.open(`t(E) :- ${goal}.`).query('t(E)')].map(String));
}
