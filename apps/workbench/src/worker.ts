// worker.ts — the compiler worker's entry: ctk-c's adapter (ctk.ts) served to the page (@go-go-golems/ctk-workbench's
// serveAdapter). The page sends the packed C library and the native backends' chunk (both gzip+base64) with 'init';
// the library is unpacked at once, the chunk when an x86-64, AArch64 or RV32 output is first asked for: its code is
// turned into a blob URL here and loaded with importScripts, after the toolkit and mid are put where it finds them.

import * as toolkit from '@go-go-golems/compiler-toolkit';
import * as mid from '@go-go-golems/ctk-mid';
import { unpackText } from '@go-go-golems/ctk-workbench';
import { serveAdapter } from '@go-go-golems/ctk-workbench/worker';
import { ctkAdapter } from './ctk.ts';
import type { NativeBackends } from './ctk.ts';
import type { LibcPack } from './libc.ts';

export interface WorkerInit {
  /** the LibcPack, JSON, packed */
  libc: string;
  /** native.ts's bundle, packed (absent: no native targets) */
  native?: string;
}

const g = globalThis as unknown as { __ctkShared: unknown; ctkNative?: NativeBackends; importScripts(url: string): void };
g.__ctkShared = { toolkit, mid };

serveAdapter(async (init, progress) => {
  const w = init as WorkerInit;
  progress('unpacking the C library');
  const libc = JSON.parse(await unpackText(w.libc)) as LibcPack;
  return ctkAdapter({
    libc,
    native: w.native
      ? async () => {
          const code = await unpackText(w.native!);
          const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
          g.importScripts(url);
          URL.revokeObjectURL(url);
          if (!g.ctkNative) throw new Error('the native backends did not load');
          return g.ctkNative;
        }
      : undefined,
  });
});
