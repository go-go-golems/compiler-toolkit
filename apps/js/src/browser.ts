// Source compilation, bytecode inspection and ign execution, without capture, file I/O or native tools.
export { compileSource, FrontEndError } from './front/generate.ts';
export type { SourceProgram } from './front/generate.ts';
export { compileModules } from './modules.ts';
export { ModuleSession, prepareModules } from './module-session.ts';
export type { ModulePackage } from './module-package.ts';
export { BYTECODES } from './bytecodes.ts';
export { jumpTarget, printInstr } from './decode.ts';
export type { Instr } from './decode.ts';
export { functionKey } from './program.ts';
export type { BytecodeFunction, Program } from './program.ts';
export { CONSTANT_OPERAND, verifyFunction } from './verify.ts';
export { translate } from './translate.ts';
export type { Translation } from './translate.ts';
export { HostRuntime } from './runtime.ts';
export type { Activation, AsyncEvent, HostCode, HostModule } from './runtime.ts';
