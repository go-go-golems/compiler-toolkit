import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile, decode, encode } from '../src/index.ts';
import type { Data, Source } from '../src/index.ts';

export interface Reference {
  samples: ({ name: string; args: Data[] } & ({ value: Data } | { error: string }))[];
  elixir: string;
  otp: string;
}

export const example = (file: string) => readFileSync(new URL('../examples/' + file, import.meta.url), 'utf8');
export const demo: Source = JSON.parse(example('demo.json'));
export const reference: Reference = JSON.parse(example('reference.json'));

export function compare(program: ReturnType<typeof compile>, { samples }: Reference) {
  for (const sample of samples) {
    const run = () => program.run(sample.name, ...sample.args.map(decode));
    const label = JSON.stringify(sample);
    if ('error' in sample) assert.throws(run, { name: sample.error }, label);
    else assert.deepEqual(encode(run()), sample.value, label);
  }
}
