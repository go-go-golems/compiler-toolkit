// Shortest distances and unreachable nodes, in the database and in linear memory. Each edge changes only what depends on it.
import { datalog } from '../src/index.ts';
import type { Batch, Row } from '../src/index.ts';
import { open, withMid } from '../src/mid.ts';

const graph = withMid(datalog.compiler(`
  node(a). node(b). node(c). node(d). node(e).
  edge(a,b,7). edge(a,c,1). edge(c,b,2). edge(b,d,1). source(a,0).
  dist(X, min(C))     :- source(X, C).
  dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).
  reach(X)            :- dist(X, C).
  alone(X)            :- node(X), not reach(X).
`), { rows: 1024 });
const db = datalog.open(graph.get('program')), linear = open(graph.get('mid'));

const text = (rows: readonly Row[]) => rows.map(r => r.join(' ')).sort().join(', ') || '-';
function report(what: string) {
  console.log(`\n${what}`);
  for (const name of ['dist', 'reach', 'alone']) {
    const [one, other] = [db, linear].map(d => {
      const { added, removed } = d.changes(name);
      return `${name.padEnd(6)}${text(d.relation(name).rows())}   added ${text(added)}   removed ${text(removed)}`;
    });
    console.log('  ' + one);
    if (one !== other) throw Error('linear memory says: ' + other);
  }
  console.log('  ran: ' + db.report.components.map(c => `${c.predicates} (${c.mode}, ${c.attempts} matches)`).join(', '));
}
const apply = (edit: (batch: Batch) => void) => { db.apply(edit); linear.apply(edit); };

report('version 0');
apply(b => b.insert('edge', 'a', 'd', 1n));
report('a shorter way to d: the old row for d is gone, reach finds d again from the new one, and alone does not run');
apply(b => b.insert('edge', 'd', 'e', 3n));
report('an edge to e: reach gets a row, and alone loses one');
apply(b => b.insert('edge', 'a', 'b', 2n).insert('edge', 'c', 'd', -1n));
report('two better edges, one with a negative weight');
apply(b => b.remove('edge', 'c', 'd', -1n));
report('the negative one goes again, and d and e get their old values from the matches that are left');

console.log('\nan edge from d to c closes a circle that gets shorter each time');
for (const d of [db, linear]) try { d.apply(b => b.insert('edge', 'd', 'c', 0n)); } catch (error) { console.log('  ' + (error as Error).message); }
report('so that batch has changed nothing');
