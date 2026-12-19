// CTK-OS-002: the `timing` event of this worktree runs the ticket's lowering study instead of tools/bench.
//   npm run gate -- link ttmp/2026/12/19/CTK-OS-002--continuations-and-the-right-to-resume/gate
//   npm run gate -- timing --label os002-lowering     the lowerings written by hand (scripts/02)
//   npm run gate -- timing --label os002-courier      the lowering os/courier generates (scripts/05)
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { NATIVE_TOOLS } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/19/CTK-OS-002--continuations-and-the-right-to-resume';

export default (g: GateConfig) => {
  g.timing.replace('bench/timed', t => ({
    ...t, arch: ['x64'], list: undefined, build: undefined, workspaces: ['os/courier'], needs: ['timing'], minutes: 3,
    inputs: { paths: [`${ticket}/scripts/*`, 'tools/uu/timed.sh', 'tools/uu/calib.c'], tools: NATIVE_TOOLS, npm: true },
    argv: ['bash', '-c', `bash tools/uu/timed.sh ~/ctk-uu/results/{label} node --conditions=ctk-source --stack-size=4000 ${ticket}/scripts/$(case {label} in os002-courier*) echo 05-courier-costs;; *) echo 02-lowering-costs;; esac).mjs time ~/ctk-uu/results/{label}.tsv`],
    results: { dir: 'ctk-uu/results', files: ['{label}.tsv', '{label}.state.txt'], to: `${ticket}/sources` },
  }));
};
