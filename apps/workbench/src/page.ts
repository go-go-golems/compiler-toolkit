// page.ts — the page script of workbench.html: ctk-c's workbench. The build put the data in the page as blobs
// (build/build.ts): the compiler worker's code, the native backends' chunk, the C library, the runner worker's code,
// the project index, each project group's files (and, in workbench-full.html, Freedoom's WAD). Each is unpacked when
// first needed. The shell is @go-go-golems/ctk-workbench/page; this file gives it ctk-c's worker, projects and runners.

import { unpack, unpackText } from '@go-go-golems/ctk-workbench';
import type { BuiltinProject, ProjectSpec } from '@go-go-golems/ctk-workbench';
import { ProjectStore } from '@go-go-golems/ctk-workbench';
import { blobText, idbKV, startWorkbench } from '@go-go-golems/ctk-workbench/page';
import type { Connection } from '@go-go-golems/ctk-workbench/page';
import { adapterClient, WorkerClient } from '@go-go-golems/ctk-workbench/worker';
import type { TargetInfo } from '@go-go-golems/ctk-workbench';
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

const need = (id: string): string => {
  const t = blobText(id);
  if (t === null) throw new Error(`the page has no blob ${id}: it was not built completely`);
  return t;
};

/** a Blob URL for code kept in a blob, made once */
const codeUrl = (id: string): (() => Promise<string>) => {
  let url: Promise<string> | null = null;
  return () => (url ??= unpackText(need(id)).then(code => URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))));
};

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
  const workerUrl = codeUrl('worker');
  const runnerUrl = codeUrl('runner');
  const connect = async (progress: (note: string) => void): Promise<Connection> => {
    progress('starting the compiler');
    const worker = new Worker(await workerUrl());
    const client = new WorkerClient(worker as unknown as ConstructorParameters<typeof WorkerClient>[0]);
    worker.onerror = e => client.abort(`the compiler worker failed: ${e.message}`);
    const init: WorkerInit = { libc: need('libc'), native: blobText('native') ?? undefined };
    const { targets } = await client.call<{ targets: TargetInfo[] }>('init', [init], progress);
    progress('');
    return {
      client: adapterClient(client),
      targets,
      terminate: () => {
        worker.terminate();
        client.abort('cancelled');
      },
    };
  };
  const sizes = Object.entries(index.blobs)
    .map(([id, b]) => `| ${id} | ${b.about} | ${(b.bytes / 1024).toFixed(0)} KiB | ${(b.packed / 1024).toFixed(0)} KiB ${b.inline ? 'inline, unpacked' : 'gzip'} |`)
    .join('\n');
  await startWorkbench({
    title: 'ctk workbench',
    subtitle: 'ctk-c in your browser · C → mid → Wasm, x86-64, AArch64, RV32',
    connect,
    projects: new ProjectStore(builtins, kv),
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
