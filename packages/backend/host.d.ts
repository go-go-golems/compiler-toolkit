// host.d.ts — the two host APIs src/ uses beyond ES2022, declared for tsconfig.src.json's check only (tsconfig.json has
// node's types). Any other host API in src/ is a type error there.
//
//   performance   common/stopwatch.ts, guarded by `typeof performance` (Date.now otherwise), so it runs anywhere;
//   TextEncoder   x64/module.ts (the descriptor's strings) and wasm/encode.ts (names): node and browsers have it,
//                 QuickJS does not. Neither runs on the P4 today; packages/rv32's `utf8` would replace it there.

declare const performance: { now(): number };
declare class TextEncoder {
  encode(s: string): Uint8Array;
}
