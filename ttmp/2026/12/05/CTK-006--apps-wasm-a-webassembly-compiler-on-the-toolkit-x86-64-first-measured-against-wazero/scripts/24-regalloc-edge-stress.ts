// 24-regalloc-edge-stress.ts — generated functions whose jumps pass many spilled values to block parameters, for the
// register allocator's relief path (apps/wasm/src/backend/common/regalloc.ts, `relieve`). Three shapes, N values of
// type i32 or f64, with and without a call that clobbers the caller-saved registers:
//   back   a loop whose back edge passes N updated values to the header (C2's test, regalloc-edges.test.ts);
//   chain  a loop with two exits into one join, which jumps on to a second join that the entry also reaches
//          (the shape of ctk-c's 20021120-1, `foo`);
//   join   an if's join whose parameters a br_if passes on to an outer block's join.
// Each module is compiled by the x86-64 backend (default and checked, verify on) and run natively against the
// interpreter (test/differential.ts, scriptAgrees). Prints one line per module; exit code 1 when one fails.
//   node --conditions=ctk-source --stack-size=4000 <this file> [--n 8,16,24] [--shape back,chain,join] [--compile-only]
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const imp = (p: string) => import(pathToFileURL(resolve(root, p)).href);
const { I, wasm } = await imp('apps/wasm/test/asm.ts');
const { compile } = await imp('apps/wasm/src/runtime.ts');
const { compileWasm } = await imp('apps/wasm/src/backend/compile.ts');
const { outcomes, scriptAgrees } = await imp('apps/wasm/test/differential.ts');

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const ns = opt('--n', '8,12,16,20,24,32,40').split(',').map(Number);
const shapes = opt('--shape', 'back,chain,join').split(',');
const compileOnly = argv.includes('--compile-only');

type T = 'i32' | 'f64';
function module(shape: string, N: number, ty: T, call: boolean): Uint8Array {
  const v = (i: number) => 1 + i;
  const counter = N + 1;
  const init = (i: number) =>
    ty === 'i32'
      ? [...I.get(0), ...I.i32(i * 7 + 1), ...I['i32.add'], ...I.set(v(i))]
      : [...I.get(0), ...I['f64.convert_i32_s'], ...I.f64bits(i + 0.5), ...I['f64.add'], ...I.set(v(i))];
  const upd1 = (i: number) =>
    ty === 'i32'
      ? [...I.get(v(i)), ...I.i32(i + 1), ...I['i32.rotl'], ...I.set(v(i))]
      : [...I.get(v(i)), ...I.f64bits(0.5), ...I['f64.mul'], ...I.f64bits(i + 1), ...I['f64.add'], ...I.set(v(i))];
  const upd2 = (i: number) =>
    ty === 'i32'
      ? [...I.get(v(i)), ...I.get(v((i + 1) % N)), ...I['i32.xor'], ...I.set(v(i))]
      : [...I.get(v(i)), ...I.get(v((i + 1) % N)), ...I.f64bits(0.25), ...I['f64.mul'], ...I['f64.sub'], ...I.set(v(i))];
  const all = (f: (i: number) => number[]) => Array.from({ length: N }, (_, i) => f(i)).flat();
  const doCall = call ? [...I.get(counter), ...I.call(1), ...I.drop] : [];
  const fold =
    ty === 'i32'
      ? [...I.get(v(0)), ...Array.from({ length: N - 1 }, (_, i) => [...I.get(v(i + 1)), ...I.i32(i), ...I['i32.rotl'], ...I['i32.xor']]).flat()]
      : [
          ...I.get(v(0)),
          ...Array.from({ length: N - 1 }, (_, i) => [...I.get(v(i + 1)), ...I.f64bits(i + 1.5), ...I['f64.mul'], ...I['f64.add']]).flat(),
          ...I['i64.reinterpret_f64'], ...I.tee(N + 2), ...I.get(N + 2), ...I.i64(32n), ...I['i64.shr_u'], ...I['i64.xor'], ...I['i32.wrap_i64'],
        ];
  const setCounter = [...I.get(0), ...I.i32(7), ...I['i32.and'], ...I.i32(1), ...I['i32.add'], ...I.set(counter)];
  const dec = [...I.get(counter), ...I.i32(1), ...I['i32.sub'], ...I.tee(counter)];
  let body: number[];
  if (shape === 'back') body = [...all(init), ...setCounter, ...I.loop(), ...all(upd2), ...doCall, ...dec, ...I.br_if(0), ...I.end, ...fold];
  else if (shape === 'chain')
    body = [
      ...all(init), ...setCounter, ...I.get(0), ...I.i32(8), ...I['i32.and'], ...I.set(counter),
      ...I.block(), ...I.get(counter), ...I['i32.eqz'], ...I.br_if(0),
      ...I.block(), ...I.loop(), ...all(upd1),
      ...I.get(counter), ...I.i32(3), ...I['i32.and'], ...I['i32.eqz'], ...I.br_if(1),
      ...all(upd2), ...doCall, ...dec, ...I.br_if(0),
      ...I.end, ...I.end, ...I.end, ...fold,
    ];
  else if (shape === 'join')
    body = [
      ...all(init), ...setCounter,
      ...I.block(), ...I.get(0), ...I.i32(1), ...I['i32.and'], ...I.if(), ...all(upd1), ...I.end,
      ...doCall, ...I.get(0), ...I.i32(2), ...I['i32.and'], ...I.br_if(0),
      ...all(upd2), ...I.end, ...fold,
    ];
  else throw new Error(`no shape ${shape}`);
  const locals = [...Array(N).fill(ty), 'i32', 'i64'];
  return wasm({
    types: [[['i32'], ['i32']]],
    funcs: [
      { type: 0, locals, export: 'many', body: [body] },
      { type: 0, body: [[...I.get(0), ...I.i32(0x9e3779b9 | 0), ...I['i32.mul']]] },
    ],
  });
}

const calls = [['many', 0], ['many', 1], ['many', 2], ['many', 3], ['many', 12345], ['many', -1]];
let bad = 0;
for (const shape of shapes)
  for (const ty of ['i32', 'f64'] as T[])
    for (const call of [false, true])
      for (const N of ns) {
        const tag = `${shape} ${ty} N=${N}${call ? ' call' : ''}`;
        const bytes = module(shape, N, ty, call);
        try {
          const st = [false, true].map(checked => compileWasm(bytes, { checked, verify: true }).stats[0].alloc);
          if (!compileOnly) await scriptAgrees(`ra-stress`, bytes, calls, outcomes(compile(bytes), calls));
          console.log(`${tag}: ok (rounds ${st.map(a => a.rounds).join('/')}, spilled ${st.map(a => a.spilled).join('/')})`);
        } catch (e) {
          bad++;
          console.log(`${tag}: FAILS ${(e as Error).message.split('\n')[0]}`);
        }
      }
process.exit(bad ? 1 : 0);
