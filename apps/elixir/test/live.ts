import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { compile } from '../src/index.ts';
import { parse } from '../src/node.ts';
import { compare, demo, example, reference } from './samples.ts';
import type { Reference } from './samples.ts';

assert.deepEqual(parse(example('siblings.ex'), 'siblings.ex'), JSON.parse(example('siblings.json')));
const parsed = parse(example('demo.ex'), 'demo.ex');
assert.deepEqual(parsed, demo);
const live: Reference = JSON.parse(execFileSync('elixir', ['test/reference.exs'], { encoding: 'utf8' }));
assert.deepEqual(live.samples, reference.samples);
compare(compile(parsed), live);
console.log(`Elixir ${live.elixir} OTP ${live.otp}: ${live.samples.length} outcomes agree`);

assert.throws(() => parse('defmodule X do\n def foo(), do: if true, do: 3\nend', 'bad.ex'), /bad.ex:2:\d+ unsupported :if/);

assert.throws(() => parse('defmodule X do\n def foo(), do: "str"\nend', 'bad.ex'), /bad.ex:2:\d+ unsupported literal "str"/);
const cli = execFileSync('node', ['--conditions=ctk-source', 'src/cli.ts', 'examples/demo.ex', 'sum',
  '["list",[["integer","2"],["atom","skip"],["integer","5"]]]', '["integer","0"]'], { encoding: 'utf8' });
assert.deepEqual(JSON.parse(cli), ['integer', '7']);
