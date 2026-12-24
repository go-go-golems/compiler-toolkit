// Clauses that change, and the seven programs, on a timing CPU of uu (scripts/32-speed.ts):
//   npm run gate -- link ttmp/2026/12/24/CTK-PROLOG-003--prolog-built-in-predicates-and-clauses-that-change/gate
//   npm run gate -- timing --label prolog-003-clauses
//   npm run gate -- unlink
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { NATIVE_TOOLS } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/24/CTK-PROLOG-003--prolog-built-in-predicates-and-clauses-that-change', script = `${ticket}/scripts/32-speed.ts`;
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined, workspaces: ['apps/prolog'], needs: ['timing'], minutes: 4,
    inputs: { paths: [script, 'tools/uu/timed.sh', 'tools/uu/calib.c'], tools: NATIVE_TOOLS, npm: true },
    argv: ['bash', '-c', `bash tools/uu/timed.sh ~/ctk-uu/results/{label} bash -c 'node --conditions=ctk-source --stack-size=4000 ${script} > ~/ctk-uu/results/{label}.md'`],
    results: { dir: 'ctk-uu/results', files: ['{label}.md', '{label}.state.txt'], to: `${ticket}/sources` },
  }));
};
