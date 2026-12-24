// The times of CTK-PROLOG-004 once more, for the whole of phase 4: all paths in random graphs, and the seven programs with the app of phase 3 and now.
//   node ttmp/2026/12/24/CTK-PROLOG-004--prolog-tables-of-answers/scripts/04-speed.ts before
//   npm run gate -- link ttmp/2026/12/24/CTK-PROLOG-006--prolog-tables-and-goals-that-wait-together/gate
//   npm run gate -- timing --label prolog-006-speed
//   npm run gate -- unlink; rm -r ttmp/2026/12/24/CTK-PROLOG-004--prolog-tables-of-answers/sources/before
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { NATIVE_TOOLS } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/24/CTK-PROLOG-004--prolog-tables-of-answers', script = `${ticket}/scripts/04-speed.ts`, run = `node --max-old-space-size=4000 --conditions=ctk-source --stack-size=4000 ${script}`;
export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined, workspaces: ['apps/prolog', 'apps/datalog'], needs: ['timing'], minutes: 10,
    inputs: { paths: [script, `${ticket}/sources/before`, 'ttmp/2026/12/23/CTK-DATALOG-002--datalog-updates-in-linear-memory/scripts/workloads.ts', 'tools/uu/timed.sh', 'tools/uu/calib.c'], tools: NATIVE_TOOLS, npm: true },
    argv: ['bash', '-c', `bash tools/uu/timed.sh ~/ctk-uu/results/{label} bash -c '(${run} paths && echo && ${run} seven) > ~/ctk-uu/results/{label}.md'`],
    results: { dir: 'ctk-uu/results', files: ['{label}.md', '{label}.state.txt'], to: 'ttmp/2026/12/24/CTK-PROLOG-006--prolog-tables-and-goals-that-wait-together/sources' },
  }));
};
