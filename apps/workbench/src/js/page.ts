import { ProjectStore, unpackText } from '@go-go-golems/ctk-workbench';
import { idbKV, startWorkbench } from '@go-go-golems/ctk-workbench/page';
import type { Runner } from '@go-go-golems/ctk-workbench/page';
import { codeUrl, compilerConnection, need } from '../connection.ts';
import { blankJSProject, examples } from './projects.ts';
import { jsViews } from './views.ts';

const runnerUrl = codeUrl('worker');
const ign: Runner = {
  title: 'Run trusted JavaScript in a fresh Ign worker',
  target: 'bytecode',
  async start(ctx) {
    const worker = new Worker(await runnerUrl());
    let finish!: (code: number | null) => void;
    const done = new Promise<number | null>(resolve => {
      finish = code => {
        worker.terminate();
        resolve(code);
      };
    });
    worker.onerror = event => {
      ctx.term.write(event.message + '\n', 'err');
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

async function main() {
  const projects = examples(JSON.parse(await unpackText(need('examples'))));
  const kv = await idbKV('ctk-workbench-js');
  await startWorkbench({
    title: 'ctk workbench',
    subtitle: 'JavaScript → Ign → TJS → Mid → native',
    projects: new ProjectStore(projects, kv, blankJSProject),
    initial: 'twice',
    targetsFor: (p, targets) => p.spec.compile.options.mode === 'modules' ? targets.filter(t => t.id === 'bytecode') : targets,
    namespace: 'js.',
    experiment: true,
    training: true,
    syncPasses: (options, disabled) => { options.eliminateLoads = !disabled.has('tjs.eliminate-loads'); },
    kv,
    connect: compilerConnection(() => null, worker => worker.postMessage('compile')),
    runners: { ign },
    examplePath: 'main.js',
    template: path => path.endsWith('.js') ? 'return 42\n' : '',
    views: jsViews,
    settings: spec => [`optimizer ${spec.optimize === false ? 'off' : 'on'}`, spec.options.train === true ? 'profiled' : 'no profile'],
    build: 'ctk-js',
    about: `# JavaScript workbench

Choose an example in the project menu. Open Guide for the expected answer, an inspection exercise and an edit. Start with [Twice](project:twice), follow the back edge in [Euclid's loop](project:gcd) or try [Linked modules](project:modules). Open [Output](view:output) to read its code, and click a line to follow the value it computes.

Choose RV32, x86-64 or AArch64 in the header. In [IR](view:ir) choose twice and step through Ign, TJS, Mid and machine IR with the arrows. [Passes](view:passes) lists the changes. Click a value to follow it through the passes, and choose Compare to see each step's changes side by side. Pin a step to compare with it, also after recompiling.

[Settings](view:settings) can turn off Mid optimization, inspect [a hot call](project:hot-call) with different inline budgets and the same profile or import a read-only JSON trace. Recording executes trusted code. Linked modules support bytecode and Ign only. Run always uses Ign.

Open [Settings](view:settings) to choose the entry file and source mode. See [Diagnostics](view:diagnostics) for refused or skipped functions.

Use [Run](view:run) only with trusted programs. Each run has a fresh worker. Stop terminates that worker and keeps the compiler available. Workers keep the page responsive and provide no security sandbox.`,
  });
}

void main().catch(error => {
  document.body.append(String(error));
  console.error(error);
});
