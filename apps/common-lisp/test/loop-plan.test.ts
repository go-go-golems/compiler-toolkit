import assert from 'node:assert/strict';
import type { Word } from '../src/world/heap.ts';
import test from 'node:test';
import { World, reader } from '../src/index.ts';
import { loopCompiler } from '../src/world/loop.ts';
import { parseLoop, planLoop } from '../src/world/loop-plan.ts';
import { Syntax } from '../src/world/syntax.ts';

function inspect(form: string, check: (s: Syntax, words: Word[]) => void) {
  const world = new World(), input = reader(world, form);
  try {
    const args = input.read()!.children.map(c => c.value).slice(1);
    world.heap.scope(keep => check(new Syntax(world, keep), args));
  } finally { input.close(); }
}

test('LOOP syntax preserves package-independent clause boundaries and nested selection', () => {
  inspect(`(loop :named scan :for x :in xs :and y := 1 :then (1+ y)
                :when (find x ys) :collect :it :into seen :else :append (list x y) :into seen :end
                :finally (return-from scan seen))`, (s, words) => {
    const clauses = parseLoop(s, words);
    assert.equal(clauses.name, s.world.intern('SCAN'));
    const [group, choice, last] = clauses.clauses;
    assert(group.kind === 'for' && choice.kind === 'if' && last.kind === 'finally');
    assert.deepEqual(group.drivers.map(x => x.kind), ['in', 'assign']);
    assert.equal(group.start, 2);
    assert.equal(group.end, choice.start);
    assert.equal(choice.end, last.start);
    assert.equal(last.end, words.length);
    assert(choice.yes[0].kind === 'accumulate' && choice.yes[0].value.it);
    assert.equal(planLoop(s, clauses).accumulators.size, 1);
  });
});

test('LOOP diagnoses cross-clause conflicts and the failing operand', () => {
  const cases = [
    ['with (a b) = nil for (c . a) in nil', 'duplicate LOOP variable A'],
    ['for k being each hash-key in h using (hash-value k)', 'duplicate LOOP variable K'],
    ['for k being each hash-key in h using (hash-key v)', 'expected USING'],
    ['for i downfrom 1 below 5', 'direction'],
    ['repeat 2 when t collect x into xs else sum y into xs', 'incompatible accumulation'],
    ['for x in xs when x collect x end always x', 'ALWAYS conflicts'],
    ['repeat 2 thereis x when t collect x', 'THEREIS conflicts'],
    ['with x = 2 collect x into x', 'duplicate LOOP variable X'],
    ['for x from 1 do (f x) for y in ys', 'late FOR'],
    ['for i below', 'missing expression after BELOW'],
    ['if a do', 'expected compound form'],
  ];
  for (const [form, message] of cases) inspect('(loop ' + form + ')', (s, words) =>
    assert.throws(() => planLoop(s, parseLoop(s, words)), new RegExp('LOOP operand [0-9]+: .*' + message)));
});

test('a second LOOP graph consumer can inspect schedules before elaboration', () => {
  inspect(`(loop for i from 0 and j from 2 for x in (error "source executed")
                if (oddp i) collect x into xs else append nil into xs end
                sum j into sum finally (return (values xs sum)))`, (s, words) => {
    const graph = loopCompiler(s, words);
    const schedule = graph.node('schedule', ['plan'], p => ({
      groups: p.groups.map(g => g.kind === 'for' ? g.drivers.map(d => d.kind) : [g.kind]),
      families: Array.from(p.accumulators.values(), a => a.family),
    }));
    assert.equal(graph.stages().get('plan').name, 'plan');
    const before = s.world.heap.describe().allocations;
    assert.deepEqual(schedule.get('schedule'), { groups: [['range', 'range'], ['in']], families: ['list', 'addition'] });
    assert.equal(s.world.heap.describe().allocations, before);
    const result = graph.get('expansion');
    assert.equal(s.items(result)[0], s.world.cl('BLOCK'));
    assert.equal(graph.get('expansion'), result);
  });
});
