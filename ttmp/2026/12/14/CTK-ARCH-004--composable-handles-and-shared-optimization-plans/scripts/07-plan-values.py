"""Move decoding into clients and keep compiler inputs plan-valued."""
from pathlib import Path
import subprocess, re

def replace(file, *pairs):
    p = Path(file)
    s = p.read_text()
    for a,b in pairs:
        assert a in s, (file,a)
        s = s.replace(a,b)
    p.write_text(s)

p = Path('packages/mid/src/opt/pipeline.ts')
s = p.read_text().replace("export type MidPlanChoice = 'standard' | 'baseline' | MidPlan;\n", '')
s = s[:s.index("function select(choice:")] + s[s.index('// A skipped pass'):]
s = s.replace("run(strategy: MidPlanChoice = 'standard')", "run(definition: MidPlan = MidPlan.standard)").replace('select(strategy).resolve(context)', 'definition.resolve(context)').replace('plan: select, replay', 'replay')
p.write_text(s)
replace('packages/mid/src/index.ts',('MidPlanChoice, ', ''))
replace('packages/mid/test/opt.test.ts',("owner.run('baseline')", "owner.run(mid.baseline)"))
replace('packages/backend/test/local-mid.test.ts',("['baseline', mid.standard", "[mid.baseline, mid.standard"), ("strategy !== 'baseline'", "strategy !== mid.baseline"))
for file in ['apps/c/src/index.ts', 'apps/js/src/tier.ts', 'apps/js/src/engines.ts','apps/wasm/src/compile.ts','apps/elixir/src/mid/lower.ts']:
    p = Path(file)
    s = p.read_text().replace("MidPlanChoice","MidPlan")
    s = s.replace("mid.plan(opts.midPlan).run(", "(opts.midPlan ?? mid.standard).run(")
    s = s.replace("strategy: MidPlan = 'standard'", "plan: MidPlan = mid.standard").replace("  const plan = mid.plan(strategy);\n", "")
    s = s.replace("mid.plan(opts.midPlan ?? 'baseline')", "opts.midPlan ?? mid.baseline")
    s = s.replace("midPlan = 'standard'", "midPlan = mid.standard").replace("mid.plan(strategy).run(", "strategy.run(")
    p.write_text(s)
replace('apps/js/src/cli.ts',("midPlan: flag('-O') ? 'standard' : 'baseline'", "midPlan: flag('-O') ? mid.standard : mid.baseline"))
replace('apps/js/test/mid-strategy.test.ts',("  assert.equal(prepareWhole(input, 'baseline'), input);\n", ""))
replace('apps/js/test/whole-helpers.ts',("import { verifyMid }", "import { mid, verifyMid }"), ("midPlan: 'baseline'", "midPlan: mid.baseline"))
replace('apps/elixir/test/mid.test.ts',("set('midPlan', 'baseline')","set('midPlan', mid.baseline)"))

p = Path('apps/typed/src/passes/pipelines.ts')
s = p.read_text()
s = s[:s.index('export type TypedPipeline')] + s[s.index('export interface PassStep'):]
s = s.replace('Readonly<Record<string, TypedPass>> = Object.fromEntries(', 'ReadonlyMap<string, TypedPass> = new Map(')
s = s.replace('PASSES[name]', 'PASSES.get(name)').replace('Object.keys(PASSES)', '[...PASSES.keys()]')
s = s.replace('const r0 = tk.pipeline', 'export const r0 = tk.pipeline')
s = s.replace("export const PIPELINES: Readonly<Record<string, Pipeline>> = {\n  r0, O0: r0.derive('O0'), O1, O2,", """export const PIPELINES: ReadonlyMap<string, Pipeline> = new Map([
  r0, r0.derive('O0'), O1, O2,""")
s = s.replace("  'O2+': O2.derive('O2+').use(PASSES.subst)", "  O2.derive('O2+').use(...passes('subst'))")
s = re.sub(r'^  (speed|loops|checks|broken): r0\.derive', '  r0.derive',s,flags=re.M)
s = s[:s.index("  r0.derive('broken')")] + """  r0.derive('broken').use(...passes('div-to-shift')),
].map(plan => [plan.name, plan.seal()]));

/** Translate command-line pass lists into ordinary editable pipelines. */
export function sequence(...names: string[]): Pipeline {
  return r0.derive(names.join(',')).use(...passes(...names));
}

""" + s[s.index('export interface OptimizeOptions'):]
s = s.replace("  return (pipeline: TypedPipeline) => {\n    const plan = resolvePlan(pipeline);\n    const occurrences = plan.steps();", "  return (plan: Pipeline) => {")
s = s.replace('module, reused, executed, occurrences,','module, reused, executed,').replace('pipeline: TypedPipeline','pipeline: Pipeline')
p.write_text(s)
replace('apps/typed/src/browser.ts',("export type { TypedPipeline } from './passes/pipelines.ts';\n",""),('O1, O2, PIPELINES, resolvePlan', 'r0, O1, O2, PIPELINES'))
for file in ['apps/typed/src/compiler.ts','apps/typed/README.md']:
    p = Path(file)
    s = p.read_text().replace("set('pipeline', 'speed')", "set('pipeline', O2)")
    s = s.replace("import { tk } from '@go-go-golems/compiler-toolkit';", "import { tk, type Pipeline } from '@go-go-golems/compiler-toolkit';")
    s = s.replace("optimizer, PIPELINES, type PassStep, type OptimizeOptions, type TypedPipeline", "optimizer, PIPELINES, r0, type PassStep, type OptimizeOptions")
    s = s.replace('A named pipeline, a list of passes or a named pipeline with specific slots disabled.','The pipeline stage holds a toolkit definition. Decode external names at the caller.')
    s = s.replace("pipeline: TypedPipeline = 'r0'", "pipeline: Pipeline = r0")
    s = s.replace('Choose a pipeline or a list of passes. Disable occurrences by their original slot.', 'Supply a pipeline. Derive a preset to edit individual occurrences.')
    s = s.replace("Object.keys(PIPELINES)", "[...PIPELINES.keys()]").replace("{ name: 'O1', disabled: ['4:fold'] }", "O1.derive('trial').use(p => p.steps().get('4:fold').disable())")
    s = s.replace("Inspect module, occurrences, steps, reused and executed together.", "Inspect module, steps, reused and executed together.")
    s = s.replace("The browser entry also exports `resolvePlan` and `TypedPipeline` for editing pass slots.", "The browser entry exports `r0`, `O1`, `O2` and the `PIPELINES` map. The compiler takes a toolkit `Pipeline`. Only the command line and Workbench decode user selections.")
    s = s.replace("compiler(project, 'O1',", "compiler(project, O1,").replace("The list of disabled slots applies after numbering", "Disabling a step preserves the original ID")
    p.write_text(s)
replace('apps/workbench/src/typed/compiler.ts', ("PIPELINES, projectFrom", "PIPELINES, projectFrom, r0"), ("Object.keys(PIPELINES)", "[...PIPELINES.keys()]"),("compiler<Evidence>(project, 'r0',", "compiler<Evidence>(project, r0,"),
 ("  const { module, steps, occurrences, reused } = graph.set('pipeline', { name, disabled }).get('optimized');","""  const plan = PIPELINES.get(name)!.derive(name);
  const occurrences = plan.steps();
  for (const id of disabled) occurrences.get(id).disable();
  const { module, steps, reused } = graph.set('pipeline', plan).get('optimized');"""))
p = Path('apps/typed/src/cli.ts')
s = p.read_text().replace('{ PASSES, PIPELINES }','{ PASSES, PIPELINES, sequence }').replace('Object.entries(PIPELINES)','PIPELINES').replace('Object.entries(PASSES)','PASSES')
s = s[:s.index('  const passes = PIPELINES')] + """  let plan;
  try {
    plan = PIPELINES.get(pipeline) ?? sequence(...pipeline.split(','));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return 2;
  }
  const build = compiler(project, plan,""" + s.split('  const build = compiler(project, passes,')[1]
p.write_text(s)
replace('apps/typed/scripts/corpus.ts', ('{ optimize, PIPELINES }', '{ optimize, PIPELINES, sequence }'), ("PIPELINES[p] ? p : p.split(':')", "PIPELINES.get(p) ?? sequence(...p.split(':'))"))
replace('apps/typed/test/replay.test.ts', ('import { O1, compiler,', 'import { O1, O2, PIPELINES, compiler,'),(", 'O1'", ", O1"),(", 'O2'", ", O2"),("graph.set('pipeline', 'broken')", "graph.set('pipeline', PIPELINES.get('broken')!)"),("compiler(input, { name: 'O1', disabled: ['4:fold'] })", "compiler(input, edit)"))
p = Path('apps/typed/test/passes.test.ts')
s = p.read_text().replace('{ optimize, PIPELINES }','{ O1, O2, optimize, PIPELINES, sequence }')
s = s.replace("PIPELINES.O1", "O1").replace("PIPELINES.O2", "O2")
s = s.replace("['O1', 'O2']", "[O1, O2]").replace("keeps(id, r0, module, pipeline)", "keeps(id, r0, module, pipeline.name)").replace('{pipeline}:','{pipeline.name}:')
s = s.replace("optimize(r0, 'O2'", "optimize(r0, O2").replace("optimize(r0, 'broken')", "optimize(r0, PIPELINES.get('broken')!)")
s = s.replace("[['lvn'], 'O2', 'loops']", "[sequence('lvn'), O2, PIPELINES.get('loops')!]")
s = s.replace("[['cfg', 'bce'], 'O2', 'speed', 'checks']", "[sequence('cfg', 'bce'), O2, PIPELINES.get('speed')!, PIPELINES.get('checks')!]")
s = s.replace('String(p)', 'p.name').replace('{p}: ', '{p.name}: ')
s = re.sub(r'optimize\(r0, \[([^\]]+)\]\)',r'optimize(r0, sequence(\1))',s)
p.write_text(s)
p = Path('apps/typed/test/named.test.ts')
s = p.read_text().replace('import { optimize }','import { optimize, sequence }').replace('optimize(before, passes)','optimize(before, sequence(...passes))')
s = re.sub(r'optimize\((.+?), \[([^\]]+)\]\)',r'optimize(\1, sequence(\2))',s)
p.write_text(s)
