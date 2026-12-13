import { ProjectStore } from '@go-go-golems/ctk-workbench';
import { idbKV, startWorkbench } from '@go-go-golems/ctk-workbench/page';
import type { Runner } from '@go-go-golems/ctk-workbench/page';
import { codeUrl, compilerConnection } from '../connection.ts';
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
  const kv = await idbKV('ctk-workbench-js');
  await startWorkbench({
    title: 'ctk workbench',
    subtitle: 'JavaScript → bytecode → Ign',
    projects: new ProjectStore(examples, kv, blankJSProject),
    initial: 'twice',
    namespace: 'js.',
    kv,
    connect: compilerConnection(() => null, worker => worker.postMessage('compile')),
    runners: { ign },
    examplePath: 'main.js',
    template: path => path.endsWith('.js') ? 'return 42\n' : '',
    views: jsViews,
    build: 'ctk-js',
    about: `# JavaScript workbench

Compile [Twice](project:twice) or [Linked modules](project:modules). Open [Output](view:output) to see instructions, hover for operand types, and click a mapped instruction to follow it to source.

[IR](view:ir) shows Ign. Select a value to see its lineage. Pin a snapshot before editing and use diff after recompiling.

Open [Settings](view:settings) to choose the entry file and source mode. See [Diagnostics](view:diagnostics) for refused or skipped functions.

Use [Run](view:run) only with trusted programs. Each run has a fresh worker. Stop terminates that worker and keeps the compiler available. Workers keep the page responsive and provide no security sandbox.`,
  });
}

void main().catch(error => {
  document.body.append(String(error));
  console.error(error);
});
