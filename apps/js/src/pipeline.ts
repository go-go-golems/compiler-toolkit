// Whole-program compilation without capture, process execution or native host tools.
export { callName, directName } from './whole/abi.ts';
export { compileWhole } from './whole/link.ts';
export type { WholeProgram } from './whole/program.ts';
export { recordProfile } from './profile-recorder.ts';
