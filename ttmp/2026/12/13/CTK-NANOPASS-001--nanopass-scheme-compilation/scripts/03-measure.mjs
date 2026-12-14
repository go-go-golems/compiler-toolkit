// The gate's timing job runs from the repository root. Keep fixture setup,
// host creation and metric collection outside both measured intervals.
import { compile, compileNanopass } from '@go-go-golems/ctk-scheme';
import { verifyWholeFile } from '../../../../../../apps/scheme/test/chibi/whole.ts';

const [, , route, commit] = process.argv;
const build = { direct: compile, nanopass: compileNanopass }[route];
const stats = { route, commit, node: process.version };
const result = verifyWholeFile((...inputs) => {
  const start = performance.now();
  const app = build(...inputs);
  stats.compileMs = performance.now() - start;
  if (app.stages) {
    stats.stages = ['L0', 'L1', 'L2', 'L3'].map(name => {
      const { core, expressions } = app.stages.get(name);
      return { name, expressions, bindings: core.bindings.length };
    });
  }
  return {
    ...app,
    instantiate(...args) {
      const vm = app.instantiate(...args);
      return {
        mem0: () => vm.mem0(),
        invoke(...call) {
          const start = performance.now();
          const answer = vm.invoke(...call);
          stats.runAndObserveMs = performance.now() - start;
          return answer;
        },
      };
    },
  };
});
console.log(JSON.stringify({ ...stats, ...result }));
