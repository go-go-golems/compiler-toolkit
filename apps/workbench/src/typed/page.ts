import { ProjectStore, unpackText } from '@go-go-golems/ctk-workbench';
import type { View, Workbench } from '@go-go-golems/ctk-workbench/page';
import { esc, guarded, idbKV, startWorkbench, toast } from '@go-go-golems/ctk-workbench/page';
import { compilerConnection, freshRunner, need } from '../connection.ts';
import { examples } from '../examples.ts';
import { guide } from '../guide.ts';
import { blankTypedProject } from './projects.ts';

function settings(wb: Workbench): View {
  return {
    title: 'Settings',
    on: ['project', 'settings', 'files'],
    render(el) {
      const { S } = wb;
      const project = S.project;
      if (!project) return;
      const c = project.spec.compile;
      el.innerHTML = `<div class="tabbody col"><div class="scroll"><form class="block saveform settings">
        <header><h2>Typed</h2><button type="button" class="btn sm" data-link="view:about">Guide</button></header>
        <p>All .typed files compile together. Edit project.json to choose their order, default pipeline and evaluator inputs.</p>
        <label>Trace functions (* for all)<input name="trace" class="filter" value="${esc(c.trace.join(' '))}"></label>
        <p class="note">Open Lab to choose the pipeline and disable individual passes.</p>
        <label class="inline"><input name="reset" type="checkbox"> Restore project pipeline and enable all passes</label>
        <button class="btn primary sm">Save and compile</button>
      </form></div></div>`;
      el.querySelector('form')!.onsubmit = guarded(async (event: SubmitEvent) => {
        event.preventDefault();
        if (S.busy || wb.compiling) return toast('Finish or cancel the current compile first.');
        const form = new FormData(event.currentTarget as HTMLFormElement);
        const trace = String(form.get('trace')).split(/[\s,]+/).filter(Boolean);
        S.rev.edit();
        await project.update({ compile: { ...c, trace, options: form.has('reset') ? {} : c.options } });
        if (S.project !== project) return;
        wb.emit('settings');
        const result = await wb.compile();
        if (result?.ok && S.project === project && !S.rev.stale) await wb.output('rv32');
      });
    },
  };
}

async function main() {
  const projects = examples(JSON.parse(await unpackText(need('examples'))));
  const kv = await idbKV('ctk-workbench-typed');
  await startWorkbench({
    title: 'ctk workbench',
    subtitle: 'Typed → RV32IMF',
    projects: new ProjectStore(projects, kv, blankTypedProject),
    initial: 'constants',
    namespace: 'typed.',
    experiment: true,
    kv,
    connect: compilerConnection(() => null, worker => worker.postMessage('compile')),
    runners: { typed: freshRunner('Run with the Typed source evaluator', 'rv32') },
    examplePath: 'main.typed',
    template: path => path.endsWith('.typed') ? 'function answer(): i32 { return 42; }\n' : '',
    views: wb => ({ about: guide(wb), settings: settings(wb) }),
    settings: spec => [
      String(spec.options.pipeline ?? 'project pipeline'),
      Array.isArray(spec.options.disabled) && spec.options.disabled.length ? 'disabled ' + spec.options.disabled.join(', ') : 'all passes',
    ],
    build: 'ctk-typed',
    about: `# Typed workbench

Compile, then open Lab. Select the second fold in [Constants](project:constants) and disable it. Compare the recorded input and output, or pin one and edit the source. In [Strength](project:strength), compare the proof for meter with signed. In [Register lab](project:regalloc-lab), follow intervals that cross a call.

Open Output for RV32IMF disassembly. Select an instruction to find the contributing values. Run uses the Typed source evaluator on a deterministic case for each function. Buffer arguments are addresses in the generated input memory.`,
  });
}

void main().catch(error => {
  document.body.append(String(error));
  console.error(error);
});
