// native.ts — the native backends' chunk (x86-64 and AArch64 assembly, RV32 images and their assembly), loaded by the
// worker the first time one of their outputs is asked for. The build bundles it alone, with the toolkit and mid taken
// from the worker's own copies (globalThis.__ctkShared: one IR registry, so the worker's mid values are the chunk's),
// and it sets globalThis.ctkNative.

import { backends } from './backends.ts';
import type { NativeBackends } from './backends.ts';

(globalThis as unknown as { ctkNative: NativeBackends }).ctkNative = backends;
