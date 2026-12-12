// index.ts — apps/qjs's API (CTK-JS-020 design-doc/01 §9.3): QuickJS built by ctk-c (build.ts), run natively (run.ts),
// its own compiler used at build time to make a program's bytecode and the bytecode read back and dumped
// (compile.ts), the bytecode decoded (bytecode.ts), and a program built with an image and a stub per function, its
// stubs specialized by CTK-045's pass (images.ts, build.ts's buildProgram).

export * from './bytecode.ts';
export * from './build.ts';
export * from './compile.ts';
export * from './images.ts';
export * from './run.ts';

/** the engines: QuickJS's interpreter as ctk-c compiles it, and the program's functions specialized */
export const ENGINES = ['interp', 'spec'] as const;
export type Engine = (typeof ENGINES)[number];
