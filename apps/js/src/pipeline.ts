// Whole-program compilation without capture, process execution or native host tools.
export { callName, directName } from './whole/abi.ts';
export { compileWhole } from './whole/link.ts';
export type { WholeProgram } from './whole/program.ts';
export { recordProfile } from './profile-recorder.ts';
export { jsCompilation } from './whole/session.ts';
export { optimizerOptions, maxCallee, eliminateLoads } from './whole/optimize.ts';
export type { OptimizerOptions, OptimizerInspection } from './whole/optimize.ts';
export { Tjs } from './tjs.ts';
