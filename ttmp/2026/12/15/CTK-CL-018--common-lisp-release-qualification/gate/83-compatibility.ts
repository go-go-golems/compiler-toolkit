import { existsSync } from 'node:fs';
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, at, NATIVE_TOOLS, NODE } from '#gate/lib.ts';
import { ticket, scripts, sourceInputs, workspaces } from './81-install.ts';

export default (g: GateConfig) => {
  // Only 83-prepare.sh creates the legacy marker, in its detached worktree.
  const old = existsSync(ticket+'sources/83-legacy.marker');
  const before = ticket+'sources/83-before.txt', after = ticket+'sources/83-after.txt';
  const emit = !existsSync(old ? before : after);
  const mode = old ? (emit ? 'legacy' : 'rollback') : 'upgrade';
  const name = 'cl/install-'+mode;
  const what = 'Check real compiled-file and image pairs against their declared Lisp reader versions';
  const data = emit ? (old ? [] : [before]) : [before,after];
  g.suite({
    name, what, cwd:'.', report:'exit',
    argv:[...NODE,scripts+'83-compatibility.mjs','{work}',mode,...data],
    arch:old ? ['x64'] : ['x64','arm64'], jobs:1, minutes:1, timeout:10, workspaces,
    inputs:{paths:[...sourceInputs,scripts+'81-roots.mjs',scripts+'83-*',...data],tools:NATIVE_TOOLS,npm:true},
    tiers:ALL,expect:{ok:at(1)},
  });
  g.join('test',{suites:[name],when:'reached',strength:'required',why:what});
};
