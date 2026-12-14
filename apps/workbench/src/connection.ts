import { unpackText } from '@go-go-golems/ctk-workbench';
import type { TargetInfo } from '@go-go-golems/ctk-workbench';
import { blobText } from '@go-go-golems/ctk-workbench/page';
import type { Connection, Runner } from '@go-go-golems/ctk-workbench/page';
import { adapterClient, WorkerClient } from '@go-go-golems/ctk-workbench/worker';

export const need = (id: string): string => {
  const t = blobText(id);
  if (t === null) throw new Error(`the page has no blob ${id}: it was not built completely`);
  return t;
};

/** a Blob URL for code kept in a blob, made once */
export const codeUrl = (id: string): (() => Promise<string>) => {
  let url: Promise<string> | null = null;
  return () => (url ??= unpackText(need(id)).then(code => URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))));
};

export function compilerConnection(init: () => unknown, prepare?: (worker: Worker) => void) {
  const workerUrl = codeUrl('worker');
  const connect = async (progress: (note: string) => void): Promise<Connection> => {
    progress('starting the compiler');
    const worker = new Worker(await workerUrl());
    const client = new WorkerClient(worker as unknown as ConstructorParameters<typeof WorkerClient>[0]);
    worker.onerror = e => client.abort(`the compiler worker failed: ${e.message}`);
    prepare?.(worker);
    const { targets } = await client.call<{ targets: TargetInfo[] }>('init', [init()], progress);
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
  return connect;
}

/** One worker per run. The packed worker also serves the compiler in a separate instance. */
const runnerUrl = codeUrl('worker');
export function freshRunner(title: string, target: string): Runner {
  return {
    title, target,
    async start(ctx) {
      const worker = new Worker(await runnerUrl());
      let finish!: (code: number | null) => void;
      const done = new Promise<number | null>(resolve => {
        finish = code => {
          worker.terminate();
          resolve(code);
        };
      });
      worker.onerror = event => {
        ctx.term.write(event.message + '\n', 'err');
        finish(1);
      };
      worker.onmessage = ({ data }) => {
        ctx.term.write((data.error ?? data.text) + '\n', data.error ? 'err' : 'out');
        finish(data.error ? 1 : 0);
      };
      worker.postMessage(ctx.output.program);
      return { done, stop: () => finish(null) };
    },
  };
}
