import { unpackText } from '@go-go-golems/ctk-workbench';
import type { TargetInfo } from '@go-go-golems/ctk-workbench';
import { blobText, toast } from '@go-go-golems/ctk-workbench/page';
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

type Port = ConstructorParameters<typeof WorkerClient>[0];
/** A browser reports a script error with a message. A worker its page's policy forbids fails with none. */
const failure = (e: ErrorEvent) => e.message ? `the compiler worker failed: ${e.message}`
  : 'this viewer does not let the page start a worker. Save the file and open it in a browser';

/** `local` serves the same calls on this thread, for a viewer that forbids workers. A long compile then blocks the page. */
export function compilerConnection(init: () => unknown, prepare?: (worker: Worker) => void, local?: (port: Port) => void) {
  const workerUrl = codeUrl('worker');
  const start = async (progress: (note: string) => void) => {
    const worker = new Worker(await workerUrl());
    const client = new WorkerClient(worker as unknown as Port);
    worker.onerror = e => client.abort(failure(e));
    prepare?.(worker);
    const { targets } = await client.call<{ targets: TargetInfo[] }>('init', [init()], progress);
    return { worker, client, targets };
  };
  const inPage = async (progress: (note: string) => void): Promise<Connection> => {
    const { port1, port2 } = new MessageChannel();
    local!(port1);
    const client = new WorkerClient(port2);
    const { targets } = await client.call<{ targets: TargetInfo[] }>('init', [init()], progress);
    progress('');
    return { client: adapterClient(client), targets, terminate: () => { port2.close(); client.abort('cancelled'); } };
  };
  const connect = async (progress: (note: string) => void): Promise<Connection> => {
    progress('starting the compiler');
    let started: Awaited<ReturnType<typeof start>>;
    try {
      started = await start(progress);
    } catch (error) {
      if (!local) throw error;
      console.warn('no worker: compiling in the page', error);
      toast('This viewer blocks workers, so the compiler runs in the page.');
      return inPage(progress);
    }
    const { worker, client, targets } = started;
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
export function freshRunner(title: string, target: string, local?: (program: unknown) => string): Runner {
  return {
    title, target,
    async start(ctx) {
      const inPage = () => {
        try {
          ctx.term.write(local!(ctx.output.program) + '\n', 'out');
          return 0;
        } catch (error) {
          ctx.term.write(String(error) + '\n', 'err');
          return 1;
        }
      };
      let worker: Worker;
      try {
        worker = new Worker(await runnerUrl());
      } catch (error) {
        if (!local) throw error;
        return { done: Promise.resolve(inPage()), stop: () => {} };
      }
      let finish!: (code: number | null) => void;
      const done = new Promise<number | null>(resolve => {
        finish = code => {
          worker.terminate();
          resolve(code);
        };
      });
      worker.onerror = event => {
        if (!event.message && local) return finish(inPage());
        ctx.term.write(failure(event) + '\n', 'err');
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
