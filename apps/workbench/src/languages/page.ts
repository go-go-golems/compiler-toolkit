import { ProjectStore, unpackText } from '@go-go-golems/ctk-workbench';
import { idbKV, startWorkbench, esc } from '@go-go-golems/ctk-workbench/page';
import { compilerConnection, freshRunner, need } from '../connection.ts';
import { examples } from '../examples.ts';
import { guide } from '../guide.ts';
import { serveAdapter } from '@go-go-golems/ctk-workbench/worker';
import { display, execute, languageAdapter } from './compiler.ts';
import { languageProject } from './projects.ts';

async function main() {
  const projects = examples(JSON.parse(await unpackText(need('examples'))));
  const kv = await idbKV('ctk-workbench-languages');
  await startWorkbench({
    title: 'ctk workbench', subtitle: 'Language laboratory',
    projects: new ProjectStore(projects, kv, languageProject),
    initial: 'tactics', namespace: 'languages.', experiment: true, kv,
    connect: compilerConnection(() => null, worker => worker.postMessage('compile'),
      port => serveAdapter(async () => languageAdapter(), port)),
    runners: { selected: freshRunner('Run selected route in a fresh worker', 'inspect',
      program => display(execute(program as Parameters<typeof execute>[0]))) },
    template: path => path.endsWith('.scm') ? '(+ 20 22)\n' : '',
    examplePath: 'README.md',
    settings: spec => [String(spec.options.language), String(spec.options.route ?? 'default')],
    views: wb => ({
      about: guide(wb),
      settings: {
        title: 'Settings', on: ['project', 'settings', 'compile', 'output'],
        render(el) {
          const project = wb.S.project;
          const graph = wb.S.summary?.graph;
          el.innerHTML = `<div class="tabbody col"><div class="scroll lab-pad">
            <h3>${esc(project?.spec.title ?? '')}</h3><p>${esc(graph?.help.summary ?? '')}</p>
            <p>Edit <b>${esc(project?.spec.compile.sources[0] ?? '')}</b> and compile. Select an output in
            <a data-link="view:experiment">Experiment</a>. Expand inputs in <a data-link="view:graph">Graph</a>.</p>
            <p>Run executes trusted inputs in a disposable worker. Stop terminates it.
            See the project Guide for input format and execution limits.</p></div></div>`;
        },
      },
    }),
    build: 'compiler-toolkit',
    about: `# Language laboratory

Choose a project and compile. The Graph tab lists the stages and the dependencies of each one. Experiment selects an output.
Pin a step before editing. A comparison across compilations uses the printed text, since their value IDs are unrelated.
Run recompiles the selected route in a fresh worker. Stop ends that worker. Only run trusted examples.`,
  });
}

void main().catch(error => { document.body.append(String(error)); console.error(error); });
