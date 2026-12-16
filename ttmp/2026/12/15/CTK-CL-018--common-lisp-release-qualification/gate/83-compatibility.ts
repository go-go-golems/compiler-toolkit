import { existsSync, readFileSync } from 'node:fs';
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { ticket, scripts, sourceInputs, workspaces } from './81-install.ts';

export function register(g: GateConfig, capture: boolean) {
  // Only 83-prepare.sh sets the reader in a historical worktree.
  const marker = ticket+'sources/83-reader';
  const reader = existsSync(marker) ? readFileSync(marker,'utf8').trim() : '3';
  const name = capture ? 'cl/install-capture' : reader === '3' ? 'cl/install-upgrade' : 'cl/install-rollback';
  const what = capture ? 'Produce a matched FASL and image from the installed compiler'
    : 'Test three real compiled-file and image pairs against the installed Lisp reader';
  const data = capture ? [] : ['before','after','current-x64','current-arm64'].map(pair=>ticket+'sources/83-'+pair+'.txt');
  g.suite({
    name, what, cwd:'.', report:'exit',
    argv:[...NODE,scripts+'83-compatibility.mjs','{work}',reader,...data],
    arch:reader === '3' ? ['x64','arm64'] : ['x64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{paths:[...sourceInputs,scripts+'81-roots.mjs',scripts+'83-*',...data],tools:NATIVE_TOOLS,npm:true},
    tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
}

export default (g: GateConfig) => register(g,false);
