import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { compile } from '../src/index.ts';
import { parse } from '../src/node.ts';
import { compare, demo, example, reference } from './samples.ts';
import type { Reference } from './samples.ts';

assert.deepEqual(parse(example('siblings.ex'), 'siblings.ex'), JSON.parse(example('siblings.json')));
assert.deepEqual(parse(example('allocation.ex'), 'allocation.ex'), JSON.parse(example('allocation.json')));
const parsed = parse(example('demo.ex'), 'demo.ex');
assert.deepEqual(parsed, demo);
const live: Reference = JSON.parse(execFileSync('elixir', ['test/reference.exs'], { encoding: 'utf8' }));
assert.deepEqual(live.samples, reference.samples);
compare(compile(parsed), live);
console.log(`Elixir ${live.elixir} OTP ${live.otp}: ${live.samples.length} outcomes agree`);

assert.throws(() => parse('defmodule X do\n def foo(), do: if true, do: 3\nend', 'bad.ex'), /bad.ex:2:\d+ unsupported :if/);

assert.throws(() => parse('defmodule X do\n def foo(), do: "str"\nend', 'bad.ex'), /bad.ex:2:\d+ unsupported literal "str"/);
for (const flags of [[], ['--engine', 'native', '--stress-gc', '--stats']]) {
  const cli = execFileSync('node', ['--conditions=ctk-source', 'src/cli.ts', ...flags, 'examples/demo.ex', 'sum',
    '["list",[["integer","2"],["atom","skip"],["integer","5"]]]', '["integer","0"]'], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(cli), ['integer', '7']);
}

const upstream = (name: string) => example('../test/upstream/' + name);
const examples = parse(upstream('kernel.ex'), 'kernel.ex');
assert.deepEqual(examples, JSON.parse(upstream('kernel.json')));
const program = compile(examples);
const beam = execFileSync('elixir', ['-r', 'test/upstream/kernel.ex', '-e',
  'for i <- 0..5, do: IO.puts(apply(KernelExamples, String.to_atom("example#{i}"), []))'], { encoding: 'utf8' });
assert.deepEqual(Array.from({ length: 6 }, (_, i) => program.run('example' + i)), beam.trim().split('\n'));
console.log('Six adapted Kernel examples agree with BEAM');

const closureSource = parse(example('closures.ex'), 'closures.ex');
assert.deepEqual(closureSource, JSON.parse(example('closures.json')));
const closures = compile(closureSource);
const makers = ['make', 'shadow', 'rebind', 'captured', 'siblings', 'in_guard'];
const equalities = execFileSync('elixir', ['-r', 'examples/closures.ex', '-e',
  makers.map(name => `IO.inspect(Closures.${name}(1) === Closures.${name}(2))`).join('\n')],
  { encoding: 'utf8' }).trim().split('\n');
assert.deepEqual(makers.map(name => closures.run('same', closures.run(name, 1n), closures.run(name, 2n))), equalities);
console.log('Closure equality agrees with BEAM', equalities);
