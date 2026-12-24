// What apps/sqlite makes of `not` and `min` if nobody tells it about them. 07-in-the-app.sh runs this in its copy.
import { datalog } from '@go-go-golems/ctk-datalog';
import { agendaFirst, lower } from './src/index.ts';
import { toSql } from './src/sql.ts';

for (const text of ['p(X) :- node(X), not closed(X).', 'dist(X, min(C)) :- edge(X, Y, C).']) {
  const program = datalog.compiler(text, s => { s.input('node', 1).input('closed', 1).input('edge', 3); }).set('strategy', agendaFirst).get('program'), goal = text.slice(0, text.indexOf('('));
  const columns = (name: string) => Array.from({ length: name === 'edge' ? 3 : 1 }, (_, i) => ({ name: 'c' + i, affinity: 'A', notNull: true, collated: false }));
  const show = (f: () => unknown) => { try { return String(f()); } catch (e) { return String(e); } };
  console.log(`${text}\n--- toSql\n${show(() => toSql(program, { goal, columns } as any))}\n--- lower\n${show(() => (lower(program, { goal }) as any).fns[0])}`);
}
