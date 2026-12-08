// native.ts — the native backends' chunk (x86-64 and AArch64 assembly, RV32 images and their assembly), loaded by the
// worker the first time one of their outputs is asked for. The build bundles it alone, with the toolkit and mid taken
// from the worker's own copies (globalThis.__ctkShared: one IR registry, so the worker's mid values are the chunk's),
// and it sets globalThis.ctkNative.

import { compileMid } from '@go-go-golems/ctk-backend';
import { compileRv32Mid } from '@go-go-golems/ctk-backend/rv32';
import { printAs } from '@go-go-golems/rv32';
import type { NativeBackends } from './ctk.ts';

const backends: NativeBackends = {
  compileMid: (m, ir, o) => ({ asm: compileMid(m, ir, o).asm }),
  compileRv32: (m, ir, o) => {
    const r = compileRv32Mid(m, ir, o);
    return { asm: printAs(r.funcs), image: r.image };
  },
};
(globalThis as unknown as { ctkNative: NativeBackends }).ctkNative = backends;
