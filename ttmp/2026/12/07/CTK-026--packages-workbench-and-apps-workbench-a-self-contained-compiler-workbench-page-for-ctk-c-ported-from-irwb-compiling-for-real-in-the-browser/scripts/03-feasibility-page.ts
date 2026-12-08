// 03-feasibility-page.ts — the page script of the feasibility measurement (bundled by 04-feasibility.ts): start the
// compiler worker from its blob, initialize it with the packed C library, compile the projects named in the URL's
// hash (#doom,sqlite), and leave the timings in window.__feas.
import { unpackText } from '@go-go-golems/ctk-workbench';
import { WorkerClient, adapterClient } from '@go-go-golems/ctk-workbench/worker';

const blob = (id: string) => document.getElementById(`blob-${id}`)!.textContent!;
const w = window as unknown as { __feas: any };
w.__feas = { log: [], done: false };
const log = (s: string) => {
  w.__feas.log.push(`${Math.round(performance.now())} ${s}`);
  console.log(s);
};
(async () => {
  const t0 = performance.now();
  const code = await unpackText(blob('worker'));
  const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
  worker.onerror = e => log(`worker error: ${e.message}`);
  const client = new WorkerClient(worker as any);
  await client.call('init', [{ libc: blob('libc'), native: blob('native') }], log);
  w.__feas.initMs = performance.now() - t0;
  const a = adapterClient(client);
  const projects = JSON.parse(await unpackText(blob('projects')));
  w.__feas.results = {};
  for (const id of location.hash.slice(1).split(',').filter(Boolean)) {
    const p = projects[id];
    const t = performance.now();
    const r = await a.compile(p.files, p.compile, () => {});
    const compileMs = performance.now() - t;
    const res: any = { ok: r.ok, compileMs, workerMs: r.ms, stats: r.stats, diag: r.diagnostics.slice(0, 3), stages: r.trace.stages };
    if (r.ok) {
      const t2 = performance.now();
      const o = await a.output('wasm', () => {});
      res.wasmMs = performance.now() - t2;
      res.wasmBytes = o.binary!.length;
      if (id === 'doom-x64') {
        const t3 = performance.now();
        const x = await a.output('x64', () => {});
        res.x64Ms = performance.now() - t3;
        res.x64Lines = x.text.split('\n').length;
      }
    }
    w.__feas.results[id] = res;
    log(`${id}: ${r.ok} ${Math.round(compileMs)} ms`);
  }
  w.__feas.done = true;
})().catch(e => {
  w.__feas.error = String(e?.stack ?? e);
  w.__feas.done = true;
});
