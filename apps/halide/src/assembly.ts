import { compileMid, type NativeTarget } from '@go-go-golems/ctk-backend';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import type { compile } from './browser.ts';

// Both targets legalize and optimize their own private copy of the cached Mid program.
function assembly(program: MidProgram, target: NativeTarget) {
  const { module, ir, features } = program;
  return compileMid(module, ir.clone(), { features, target, verify: true }).asm;
}

/** Extend one image graph with independently demandable assembly targets. */
export function withAssembly(graph: ReturnType<typeof compile>) {
  const extended = graph
    .node('x64', ['mid'], program => assembly(program, 'x64'))
    .node('a64', ['mid'], program => assembly(program, 'a64'));
  extended.stages().get('x64').output('x86-64 assembly').doc({ summary: 'Generate Linux System V assembler text from a private Mid copy.' });
  extended.stages().get('a64').output('AArch64 assembly').doc({ summary: 'Generate Linux AAPCS64 assembler text from a private Mid copy.' });
  return extended;
}
