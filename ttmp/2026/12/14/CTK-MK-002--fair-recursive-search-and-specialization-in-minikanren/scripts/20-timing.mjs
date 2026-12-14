import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { compile, run } from '@go-go-golems/ctk-minikanren';
import { circuitAnswers, network, walks } from '../../../../../../apps/minikanren/examples/network.ts';

// One complete return to the departure interchange, retaining the path.
const query = walks(network, 'Central');
const routes = ['checked', 'specialized'];
let expected;
for (const route of [...routes, ...routes.reverse()]) {
  const begin = performance.now();
  const plan = compile(query).get(route);
  const execute = performance.now();
  const { answers, work, stopped } = run(plan, { limit: circuitAnswers });
  const end = performance.now();
  assert.equal(stopped, 'limit');
  assert.equal(answers.length, circuitAnswers);
  const digest = createHash('sha256').update(JSON.stringify(answers)).digest('hex');
  expected ??= digest;
  assert.equal(digest, expected);
  console.log(JSON.stringify({ study:'search', revision:process.argv[2], node:process.version, route,
    answers:answers.length, digest, work, compileMs:execute-begin, runMs:end-execute }));
}
