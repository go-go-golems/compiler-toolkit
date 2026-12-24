// The seven programs of apps/prolog before this ticket and now, on a timing CPU of uu (scripts/13-before-and-after.ts speed):
//   npm run gate -- link ttmp/2026/12/23/CTK-PROLOG-001--prolog-from-text-with-call-n-on-every-engine/gate
//   npm run gate -- timing --label prolog-001-speed
//   npm run gate -- unlink
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { NATIVE_TOOLS } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/23/CTK-PROLOG-001--prolog-from-text-with-call-n-on-every-engine', script = `${ticket}/scripts/13-before-and-after.ts`;
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined, workspaces: ['apps/prolog'], needs: ['timing'], minutes: 2,
    inputs: { paths: [script, `${ticket}/sources/before`, 'tools/uu/timed.sh', 'tools/uu/calib.c'], tools: NATIVE_TOOLS, npm: true },
    argv: ['bash', '-c', `bash tools/uu/timed.sh ~/ctk-uu/results/{label} bash -c 'node --conditions=ctk-source --stack-size=4000 ${script} speed > ~/ctk-uu/results/{label}.md'`],
    results: { dir: 'ctk-uu/results', files: ['{label}.md', '{label}.state.txt'], to: `${ticket}/sources` },
  }));
};
