// The guests of the tests, what answers their requests, and what they print when they run undisturbed: the original
// program on Mid's interpreter, whose imports answer directly. Nothing of Courier takes part in that run.

import { FuncInst, instantiate } from '@go-go-golems/ctk-run';
import { f32, f64, funcTypes } from '@go-go-golems/ctk-mid';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import { planStops } from '../src/index.ts';
import type { Guest, Process, Request, Value } from '../src/index.ts';
import { assemble, calls, sum, tree, types, wat } from '../examples/programs.ts';

export interface Memory {
  read(at: number, length: number): Uint8Array;
  write(at: number, bytes: Uint8Array): void;
}
/** answers the requests of one run, in order */
export type World = (op: string, args: readonly Value[], memory: Memory) => Value[];
export interface Case {
  name: string;
  program: MidProgram;
  guest: Guest;
  entry: string;
  args: Value[];
  /** a fresh world, and what it has seen written */
  world: () => { serve: World; output: string[] };
  expected: { results: Value[]; output: string[] };
}

export const LOG = Array.from({ length: 12 }, (_, i) => `job ${String(i + 1).padStart(2, '0')} done on ${i % 3 ? 'beta' : 'alpha'}`).join('\n') + '\n';

/** files and a console, as Chapter 18's alpha has them */
function system() {
  const output: string[] = [];
  const file = new TextEncoder().encode(LOG);
  let at = 0;
  const serve: World = (op, args, memory) => {
    const [a, ptr, length] = args as number[];
    switch (op) {
      case 'os.putc': output.push(String.fromCharCode(a)); return [];
      case 'os.open': return [new TextDecoder().decode(memory.read(a, ptr)) === '/home/ada/log.txt' ? 3 : -2];
      case 'os.read': {
        const part = file.slice(at, at + length);
        memory.write(ptr, part);
        at += part.length;
        return [part.length];
      }
      case 'os.close': return [0];
    }
    throw new Error(`no request ${op}`);
  };
  return { serve, output };
}
/** answers that depend on how many requests came before, and a record of what was asked */
function oracle() {
  const output: string[] = [];
  const serve: World = (op, args) => {
    output.push(`${op}(${args.map(String).join(',')})`);
    const n = output.length;
    if (op === 'os.suspend') return [];
    if (op === 'os.ask') return [(args[0] as number) * 10 + n];
    return [(args[1] as number) + n / 4, BigInt.asIntN(64, (args[0] as bigint) * 3n + BigInt(n))];
  };
  return { serve, output };
}

/** the original program on the interpreter: i32 and i64 as they are, floats as bits */
function reference(program: MidProgram, entry: string, args: Value[], world: Case['world']): Case['expected'] {
  const { serve, output } = world();
  const { module } = program;
  const inst = instantiate(program, (from, name) => {
    const im = module.imports.find(i => i.module === from && i.name === name)!;
    const type = module.types[(im.desc as { type: number }).type];
    const memory: Memory = {
      read: (at, length) => inst.mem0().u8.slice(at, at + length),
      write: (at, bytes) => inst.mem0().u8.set(bytes, at),
    };
    const host = (raw: unknown[]) => serve(`${from}.${name}`, raw.map((x, i) => value(type.params[i] as string, x)), memory).map((x, i) => bits(type.results[i] as string, x));
    return { kind: 'func', value: new FuncInst(type, null, name, host) };
  });
  const type = funcTypes(module)[module.exports.find(e => e.name === entry)!.index];
  return { results: (inst.invoke(entry, args) as unknown[]).map((x, i) => value(type.results[i] as string, x)), output };
}
const value = (t: string, x: unknown): Value => t === 'f64' ? f64(x as bigint) : t === 'f32' ? f32(x as number) : x as Value;
const scratch = new DataView(new ArrayBuffer(8));
function bits(t: string, x: Value): unknown {
  if (t === 'f64') return scratch.setFloat64(0, x as number), scratch.getBigUint64(0);
  if (t === 'f32') return scratch.setFloat32(0, x as number), scratch.getUint32(0);
  return x;
}

function make(name: string, program: MidProgram, entry: string, args: Value[], world: Case['world']): Case {
  return { name, program, guest: planStops(program).lower(), entry, args, world, expected: reference(program, entry, args, world) };
}
export const cases: Case[] = [
  make('sum', sum(), 'outer', [10], oracle),
  make('sum, late use', sum({ late: true }), 'outer', [30], oracle),
  make('tree', tree(), 'tree', [4], oracle),
  make('types', await assemble('types', types), 'types', [5], oracle),
  make('calls', await assemble('calls', calls), 'calls', [7], oracle),
  make('wc', await wat('wc.wat'), '_start', [], system),
];

/** answer the process's request from a world */
export const answer = (p: Process, serve: World): Process => {
  const { op, args } = p.request as Request;
  return p.reply(serve(op, args, p));
};
