// engine.ts — what can run a guest: anything that calls exports and shows memory.
import { web } from './web.ts';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import type { NativeInstance } from '@go-go-golems/ctk-run/instance';
import type { MidProgram } from '@go-go-golems/ctk-mid';

export type Engine = Pick<NativeInstance, 'invoke' | 'snapshot' | 'close'>;
/** starts a program: its memory and globals are fresh */
export type Open = (program: MidProgram) => Engine;

/** code of this machine, in a process of its own (Linux on x86-64 or AArch64, with a C compiler) */
export const native: Open = program => nativeInstance(program);

export { web };

export const engines: Readonly<Record<string, Open>> = { native, web };
