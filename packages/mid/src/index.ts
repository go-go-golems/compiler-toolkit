// opt/index.ts — the IR passes of the optimizer, by name, for the pipeline (backend/compile.ts) and for the spec
// runner, which runs the whole suite on the interpreter after any of them (`npm run spec -- --legalize bounds,checks`).
// Every pass here keeps the wasm IR executable: the ops it makes have an eval.

export { mergeChecks, dominatedChecks, versionLoops, checkOpt, CHECK_OPT_OPS, splitAddress } from './checks.ts';
export { analyzeRanges } from './ranges.ts';
export { unrollLoops, unrollFactor } from './unroll.ts';
export { vectorizeLoops, vectorizeFn } from './vectorize.ts';
export type { VectorizeDecision } from './vectorize.ts';
export type { Range, Ranges } from './ranges.ts';
