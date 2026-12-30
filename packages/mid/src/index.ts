// index.ts — the API of @go-go-golems/ctk-mid: mid, the SSA IR on blocks with parameters that front ends lower into
// (Wasm modules through apps/wasm's translator; C and others with the SSA builder), its passes, and what the targets
// read.
//
//   ir.ts        the IR: Wasm's operations as ops with an exact eval each, the mid-only ops (`ptr`, `global.addr`,
//                `func.addr`, frames), facts, `mem.check`/`mem.checks`/`mem.inbounds`, block parameter types,
//                `ModuleMeta`
//   facts.ts     what facts mean: POISON, `UBError`, the checks, `ParamFacts`
//   values.ts    facts keyed to SSA values: VALUE_FACTS, `rangeOf`, the folds they decide, `assertFacts` (CTK-045)
//   verify.ts    `verifyMid`: types, frames and facts (beside tk.std.verifySSA)
//   numeric.ts   the scalar semantics (the eval tables), `Trap`
//   simd.ts      the v128 semantics
//   opcodes.ts   the instruction set: names, signatures, the binary opcodes, the SIMD families
//   module.ts    the module description: types, imports, exports, globals, tables, memories, segments
//   runtime.ts   `MidRuntime`, the context the evals read memory, tables, globals, calls and the stack pointer from
//   ssa.ts       `SsaBuilder`, SSA construction for front ends (Braun et al.), and an SSA updater for passes that copy
//                or reroute blocks (`SsaBuilder.updater`)
//   serial.ts    a module in mid as text (JSON) and back: one process lowers a program, another runs it
//   legalize.ts  `legalizeMid` (mid to the Wasm subset the targets read), the bounds legalization (`mem.check` before
//                every access), and the IR passes by command-line name
//   opt/         ranges (unsigned, signed), unroll, checks (the bounds-check optimization), clone (loop versioning),
//                vectorize, inline, retdup (tail duplication of return blocks), divide (division by a constant: the
//                magic numbers simplify multiplies by)
//   spec/        specializeMid: an annotated interpreter specialized on constant bytecode at its calls (CTK-045)
//   instrument/  profile: `profileMid`, counters of calls, blocks and time in the program's own memory (-fprofile),
//                `readProfile` of them (CTK-028); limit: `limitMid`, a trap after a number of blocks the host sets
//
// Every pass keeps the IR executable: the ops it makes have an eval, so `module.run` checks it.

export * from './ir.ts';
export * from './numeric.ts';
export * from './simd.ts';
export * from './opcodes.ts';
export * from './module.ts';
export * from './runtime.ts';
export * from './facts.ts';
export * from './values.ts';
export * from './verify.ts';
export * from './ssa.ts';
export * from './serial.ts';
export * from './goto.ts';
export * from './legalize.ts';
export * from './opt/ranges.ts';
export * from './opt/clone.ts';
export * from './opt/unroll.ts';
export * from './opt/checks.ts';
export * from './opt/vectorize.ts';
export * from './opt/inline.ts';
export * from './opt/retdup.ts';
export * from './opt/simplify.ts';
export * from './opt/divide.ts';
export { OPT_MAX_CALLEE, OPT_PASSES } from './opt/pipeline.ts';
export type { OptOptions, MidFacts, MidPlan, MidSettings, MidFunctionPass, MidObservation, MidRegion } from './opt/pipeline.ts';
export * from './opt/gvn.ts';
export * from './opt/alias.ts';
export * from './opt/licm.ts';
export * from './opt/tre.ts';
export * from './opt/sr.ts';
export * from './opt/unswitch.ts';
export * from './opt/promote.ts';
export * from './opt/idiom.ts';
export * from './opt/dead.ts';
export * from './opt/continue.ts';
export * from './opt/gcroots.ts';
export * from './opt/slots.ts';
export * from './instrument/profile.ts';
export * from './instrument/limit.ts';
export * from './spec/specialize.ts';
export * from './spec/check.ts';
export * from './program.ts';
export * from './control.ts';
export * from './trace.ts';
