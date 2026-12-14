import { readFileSync } from 'node:fs';
import type { Pipeline, Shape } from '../src/index.ts';

interface Fixture extends Shape { name: string; pipeline: Pipeline; input: number[]; output: number[] }
export const oracle: { halide: string; images: Fixture[] } =
  JSON.parse(readFileSync(new URL('pipelines.json', import.meta.url), 'utf8'));
export const sample = (name: string) => oracle.images.find(f => f.name === name)!;
