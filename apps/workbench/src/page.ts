// page.ts — the page script of workbench.html: ctk-c's workbench. The build put the data in the page as blobs
// (build/build.ts): the compiler worker's code, the native backends' chunk, the C library, the runner worker's code,
// the project index, each project group's files (and, in workbench-full.html, Freedoom's WAD). Each is unpacked when
// first needed. The shell is @go-go-golems/ctk-workbench/page; this file gives it ctk-c's worker, projects and runners.

import { unpack, unpackText } from '@go-go-golems/ctk-workbench';
import type { BuiltinProject, ProjectSpec } from '@go-go-golems/ctk-workbench';
import { ProjectStore } from '@go-go-golems/ctk-workbench';
import { blobText, idbKV, startWorkbench } from '@go-go-golems/ctk-workbench/page';
import { codeUrl, compilerConnection, need } from './connection.ts';
import { settings, blankCProject } from './settings.ts';
import { runners } from './runners.ts';
import type { WorkerInit } from './worker.ts';
import { ABOUT } from './about.ts';

/** the project index the build writes (blob `index`) */
export interface PageIndex {
  build: { at: string; commit: string; full: boolean };
  projects: { spec: ProjectSpec; blob: string; size: { files: number; bytes: number }; files?: Record<string, string> }[];
  /** what each blob holds, for the About view */
  blobs: Record<string, { bytes: number; packed: number; about: string; inline?: boolean }>;
}

async function main(): Promise<void> {
  const index = JSON.parse(await unpackText(need('index'))) as PageIndex;
  const groups = new Map<string, Promise<Record<string, string>>>();
  const groupFiles = (blob: string): Promise<Record<string, string>> => {
    let g = groups.get(blob);
    if (!g) groups.set(blob, (g = unpackText(need(`files-${blob}`)).then(t => JSON.parse(t) as Record<string, string>)));
    return g;
  };
  const builtins: BuiltinProject[] = index.projects.map(p => ({
    spec: p.spec,
    size: p.size,
    files: async () => ({ ...(p.files ?? (await groupFiles(p.blob))) }),
  }));
  const kv = await idbKV();
  const runnerUrl = codeUrl('runner');
  const connect = compilerConnection((): WorkerInit => ({ libc: need('libc'), native: blobText('native') ?? undefined }));
  const sizes = Object.entries(index.blobs)
    .map(([id, b]) => `| ${id} | ${b.about} | ${(b.bytes / 1024).toFixed(0)} KiB | ${(b.packed / 1024).toFixed(0)} KiB ${b.inline ? 'inline, unpacked' : 'gzip'} |`)
    .join('\n');
  await startWorkbench({
    title: 'ctk workbench',
    subtitle: 'ctk-c in your browser · C → mid → Wasm, x86-64, AArch64, RV32',
    connect,
    projects: new ProjectStore(builtins, kv, blankCProject),
    namespace: '',
    profiling: true,
    examplePath: 'main.c, include/util.h',
    template: path => path.endsWith('.c') ? '#include <stdio.h>\n\nint main(void) {\n  return 0;\n}\n' : '',
    views: wb => ({ settings: settings(wb) }),
    kv,
    runners: runners(runnerUrl),
    about: `${ABOUT}\n\n## This build\n\nBuilt ${index.build.at} from ${index.build.commit}${index.build.full ? ', with Freedoom\'s WAD inside' : ''}.\n\n| blob | what | size | in the page |\n|---|---|---|---|\n${sizes}\n`,
    initial: 'hello',
    embedded: async name => {
      const b = blobText(`external-${name}`);
      return b ? unpack(b) : null;
    },
    build: `${index.build.at.slice(0, 16).replace('T', ' ')} · ${index.build.commit}`,
  });
}

main().catch(e => {
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#e2001a;padding:16px">The workbench did not start: ${String((e as Error)?.stack ?? e).replace(/</g, '&lt;')}</pre>`);
  console.error(e);
});
