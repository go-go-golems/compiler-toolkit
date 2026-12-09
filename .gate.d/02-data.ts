// 02-data.ts — third-party data: the pins of what suites read (a fingerprint's data part), the spec suite's data as a
// fetch, and the folders no suite reads. A fetch runs before every job of a suite that names it, on whichever host runs
// the job, so a branch's new fetch (in its ticket's script) makes its data on the first request with nothing prepared
// on the hosts; it must exit 0 when its data is already in place. Data that nothing here can make is a suite's `data`.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { GateConfig } from '@go-go-golems/ctk-gate';

interface Pin {
  name: string;
  sha256: string;
}

/** third-party data by name → its pinned sha256 (several archives: their sha256s joined), from the manifests that fetch
 * them: apps/c/libc/fetch.ts, apps/wasm/src/spec/data.ts and ehdata.ts, apps/c/realworld/<project>/manifest.json */
const loadIn = async (root: string, f: string): Promise<Record<string, unknown>> => (existsSync(join(root, f)) ? ((await import(pathToFileURL(join(root, f)).href)) as Record<string, unknown>) : {});

/** the ladder's pin, as apps/js/ladder/fetch.ts's ladderPin computes it (the extraction is ctk-js-ladder-<its first 12>) */
function ladderPin(manifest: string): string {
  const m = JSON.parse(readFileSync(manifest, 'utf8')) as { packages: { name: string; version: string; sha256: string }[] };
  return createHash('sha256').update(m.packages.map(p => `${p.name}@${p.version}:${p.sha256}`).join('\n')).digest('hex');
}

async function pins(root: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const load = (f: string) => loadIn(root, f);
  const libc = await load('apps/c/libc/fetch.ts');
  for (const k of ['WASI_LIBC', 'LIBC_TEST', 'COMPILER_RT']) {
    const p = libc[k] as Pin | undefined;
    if (p) out[p.name] = p.sha256;
  }
  const spec = (await load('apps/wasm/src/spec/data.ts'))['SPEC_DATA'] as Pin | undefined;
  if (spec) out['spec'] = spec.sha256;
  const eh = (await load('apps/wasm/src/spec/ehdata.ts'))['EH_DATA'] as Pin | undefined;
  if (eh) out['eh-spec'] = eh.sha256;
  // apps/js (CTK-JS-001): node v22.23.5, the node that captures (both architectures' archives), and the package ladder's
  // tarballs; read as JSON, so that reading the configuration runs none of apps/js's code
  const node22 = join(root, 'apps/js/tools/node22.json');
  if (existsSync(node22)) out['node-22.23.5'] = Object.values((JSON.parse(readFileSync(node22, 'utf8')) as { sha256: Record<string, string> }).sha256).join('+');
  const ladder = join(root, 'apps/js/ladder/manifest.json');
  if (existsSync(ladder)) out['js-ladder'] = ladderPin(ladder);
  const dir = join(root, 'apps/c/realworld');
  if (existsSync(dir))
    for (const p of readdirSync(dir).sort()) {
      const f = join(dir, p, 'manifest.json');
      if (!existsSync(f)) continue;
      const m = JSON.parse(readFileSync(f, 'utf8')) as { name: string; version: string; archives?: { sha256: string }[]; patches?: string[] };
      const sums = (m.archives ?? []).map(a => a.sha256).join('+');
      // the extraction's name (36-suites-realworld.ts): with patches, their hash is in the name already
      out[`${m.name}-${m.version}`] = sums;
      if (m.patches?.length) {
        const h = createHash('sha256');
        for (const x of m.patches) h.update(readFileSync(join(dir, p, x.slice(5)))).update('\0');
        out[`${m.name}-${m.version}-patched-${h.digest('hex').slice(0, 12)}`] = sums;
      }
    }
  return out;
}

export default async (g: GateConfig) => {
  g.dataPins(pins);
  // the WebAssembly spec suite's test data: the pinned archive, fetched by its sha256 and extracted into the tree; two
  // jobs fetching at once are safe (it extracts into a new directory and renames it into place). Its data is
  // $CTK_THIRD_PARTY/<SPEC_DATA.name>, which a submission looks for to say whether a host has it yet
  const spec = (await loadIn(g.root, 'apps/wasm/src/spec/data.ts'))['SPEC_DATA'] as Pin | undefined;
  g.fetch({ name: 'spec', what: "the WebAssembly spec suite's test data (apps/wasm/src/spec/data.ts)", argv: ['node', 'apps/wasm/src/spec/data.ts'], ...(spec ? { dir: spec.name } : {}) });
  // the exception-handling proposal's spec scripts, final and legacy form (CTK-032): pinned .wast files converted by
  // pinned WASI builds of wasm-tools and wabt, run under node:wasi; $CTK_THIRD_PARTY/<EH_DATA.name>
  const eh = (await loadIn(g.root, 'apps/wasm/src/spec/ehdata.ts'))['EH_DATA'] as Pin | undefined;
  g.fetch({ name: 'eh-spec', what: "the WebAssembly exception-handling spec scripts (apps/wasm/src/spec/ehdata.ts)", argv: ['node', 'apps/wasm/src/spec/ehdata.ts'], ...(eh ? { dir: eh.name } : {}) });
  // apps/js (CTK-JS-001): node v22.23.5 for the captures (apps/js/tools/node22.ts; the host's architecture's build, in
  // node-v22.23.5-linux-<arch>: the x64 name is the one a submission looks for), and the package ladder's packages
  g.fetch({ name: 'node-22.23.5', what: 'node v22.23.5, the node whose V8 apps/js captures with (apps/js/tools/node22.ts)', argv: ['node', 'apps/js/tools/node22.ts'], dir: 'node-v22.23.5-linux-x64' });
  const ladder = join(g.root, 'apps/js/ladder/manifest.json');
  g.fetch({ name: 'js-ladder', what: "apps/js's package ladder: pinned npm tarballs (apps/js/ladder/fetch.ts)", argv: ['node', 'apps/js/ladder/fetch.ts'], ...(existsSync(ladder) ? { dir: `ctk-js-ladder-${ladderPin(ladder).slice(0, 12)}` } : {}) });
  // ticket folders hold history (designs, diaries, one-off scripts): no workspace's code names one (refs.ts, the suite
  // check/ticket-references), so a change there reaches nothing
  g.inert(['ttmp/']);
};
