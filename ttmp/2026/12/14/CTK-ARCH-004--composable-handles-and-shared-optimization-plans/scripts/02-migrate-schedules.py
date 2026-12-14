from pathlib import Path

src = Path('packages/toolkit/src')
p = src / 'pass.ts'
s = p.read_text().split('/** A named order over existing passes.')[0]
s = s[:s.index('function inOrder')] + s[s.index('/** passes in order */'):]
s = s.replace('return inOrder(passes, target);','for (const p of passes) p.applyTo(target);\n    return target;')
s = s.replace("import { Documented }", "import { Plan } from './plan.ts';\nimport type { Step } from './plan.ts';\nimport { Documented }")
p.write_text(s + Path(__file__).with_name('02-pipeline.ts').read_text())
p = src / 'index.ts'
s = p.read_text().replace('Analysis, Pipeline, changes', 'Analysis, pipeline, changes')
s = s.replace('pipeline: (name: string, ir?: IR<any>): Pipeline => new Pipeline(name, ir),', 'pipeline,')
p.write_text(s + "export { Plan } from './plan.ts';\nexport type { Step, BoundStep } from './plan.ts';\n")
p = src / 'replay.ts'
s = p.read_text().replace("import { changes } from './pass.ts';\nimport type { Pipeline }", "import { changes, Pipeline }")
s = s[:s.index('export interface ReplayPlan')] + """export interface ReplayPlan<C = undefined> {
  /** Select enabled steps with this context. */
  context?: C;
""" + s[s.index('  /** Stop after'):]
s = s.replace('run(plan: Pipeline, options: ReplayPlan = {})','run<C>(plan: Pipeline<C>, options: ReplayPlan<C> = {})')
s = s.replace('const { steps } = plan;', 'const steps = plan.active(options.context);').replace('{ slots, stop', '{ stop')
s = s[:s.index('    if (slots')] + s[s.index('    if (!Number.isInteger(stop)'):]
s = s.replace("    const slot = (i: number) => slots ? slots[i] : String(i);\n", "")
s = s.replace("this.passes[i] !== steps[i] || this.records[i].slot !== slot(i)", "this.passes[i] !== steps[i].pass || this.records[i].slot !== steps[i].id || steps[i].pass instanceof Pipeline")
s = s.replace("const pass = steps[i];", "const { pass, id } = steps[i];").replace('slot(i)', 'id')
p.write_text(s.replace('this.passes = steps.slice(0, stop);','this.passes = steps.slice(0, stop).map(s => s.pass);'))

p = Path('apps/typed/src/passes/pipelines.ts')
s = p.read_text().replace('TypedPipeline = string', 'TypedPipeline = Pipeline | string')
s = s.replace('const O1 =','export const O1 =').replace('const O2 =','export const O2 =')
s = s.replace('export function resolvePlan(input: TypedPipeline) {', '''for (const plan of Object.values(PIPELINES)) plan.seal();

export function resolvePlan(input: TypedPipeline): Pipeline {''')
s = s[:s.index('  let plan: Pipeline;')] + """  if (typeof input === 'string') return named(input);
  if ('steps' in input) return input;
  if ('disabled' in input) {
    const plan = named(input.name).derive(input.name);
    const steps = plan.steps();
    for (const id of input.disabled) steps.get(id).disable();
    return plan;
  }
  return r0.derive('custom').use(...passes(...input));
}

""" + s[s.index('export interface OptimizeOptions'):]
s = s.replace('const { plan, slots, occurrences } = resolvePlan(pipeline);','const plan = resolvePlan(pipeline);\n    const occurrences = plan.steps();').replace('owner.run(plan, { slots, keep:', 'owner.run(plan, { keep:')
p.write_text(s)
p = Path('apps/typed/src/browser.ts')
p.write_text(p.read_text().replace('export { PIPELINES,', 'export { O1, O2, PIPELINES,'))
p = Path('apps/workbench/src/typed/compiler.ts')
p.write_text(p.read_text().replace('occurrences.map(({ id, pass }) => {', 'occurrences.map(step => {\n      const { id, pass } = step;').replace('help: pass.help()', 'help: step.help()'))
for f in ['apps/typed/src/cli.ts', 'apps/typed/test/passes.test.ts', 'packages/backend/test/local-mid.test.ts']:
    p = Path(f)
    s = p.read_text().replace('.steps.map(p => p.name)', '.steps().map(p => p.name)')
    s = s.replace('assert.deepEqual(PIPELINES.O2.steps.slice(0, PIPELINES.O1.steps.length), PIPELINES.O1.steps);', '''const prefix = PIPELINES.O1.steps().describe();
  assert.deepEqual(PIPELINES.O2.steps().describe().slice(0, prefix.length), prefix);''')
    p.write_text(s)

p = Path('apps/js/src/whole/optimize.ts')
s = p.read_text()
s = s[:s.index('    const enabled = all.filter')] + """    const pipeline = tk.pipeline('profiled', Tjs);
    for (const pass of all) pipeline.step(pass.name, pass);
    for (const step of pipeline.steps()) {
      if ((optional.includes(step.name) && opts.disabled?.includes(step.name))
          || (step.name === 'tjs.eliminate-loads' && !eliminateLoads.read(opts.eliminateLoads))) step.disable();
    }
    return { all, pipeline };
""" + s[s.index('  };\n}',s.index('    const enabled = all.filter')):]
p.write_text(s.replace('slots: active.steps.map(p => p.name), ', ''))
p = Path('packages/mid/src/opt/pipeline.ts')
s = p.read_text().replace("pipeline.use(prefix, functionRegion(plan, context, record))", "pipeline.step('inline+cleanup', prefix).step('function', functionRegion(plan, context, record))")
p.write_text(s.replace("slots: ['inline+cleanup', 'function'], ", ""))
