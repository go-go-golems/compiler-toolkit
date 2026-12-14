/** Browser-safe entry points. Disk access belongs to read-project.ts and the CLI. */
export { CompileError, compile, fileLine, projectFrom } from './project.ts';
export type { Project } from './project.ts';
export { compiler } from './compiler.ts';
export { evaluate, casesFrom } from './eval.ts';
export type { TypedPipeline } from './passes/pipelines.ts';
export { O1, O2, PIPELINES, resolvePlan } from './passes/pipelines.ts';
export type { TypedModule, TypedValue } from './ir.ts';
export { observeDecisions } from './passes/basic.ts';
export { allocationRows, listing } from './backend/index.ts';
export type { Rv32Image } from './backend/index.ts';
export { RA, REGS } from './backend/encode.ts';
