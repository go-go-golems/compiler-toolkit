"""One-time update of Mid clients. Keep preexisting benchmark column identifiers."""
from pathlib import Path
import subprocess, re
for file in subprocess.check_output(['git','ls-files','apps','packages','tools'],text=True).splitlines():
    p = Path(file)
    if p.suffix != '.ts' or file.endswith('mid/src/opt/pipeline.ts'): continue
    s = old = p.read_text()
    if not re.search(r'optimizeMid|midStrategy|MidStrategy|midOptimizer',s): continue
    def imports(m):
        names = m[1].split(', ')
        if not set(names).intersection(['midStrategy','describeMidStrategy','midOptimizer','optimizeMid']): return m[0]
        names = [n for n in names if n not in ['midStrategy','describeMidStrategy','midOptimizer','optimizeMid']]
        if 'mid' not in names: names.append('mid')
        return "import { " + ', '.join(names) + " } from '@go-go-golems/ctk-mid';"
    s = re.sub(r"import \{ ([^\n]+?) \} from '@go-go-golems/ctk-mid';",imports,s)
    s = s.replace('MidStrategyBuilder','MidPlan').replace('MidStrategy','MidPlanChoice')
    s = s.replace('midStrategy(', 'mid.standard.derive(').replace('midOptimizer(', 'mid.replay(').replace('midStrategy','midPlan')
    if file == 'apps/c/src/index.ts':
        s = s.replace('optimizeMid(program.ir, {','mid.plan(opts.midPlan).run(program.ir, {').replace('}, opts.midPlan);','});')
        s = s.replace("ctk-mid's optimizeMid","ctk-mid's mid.standard")
    if file == 'tools/bench-js/compile-time.ts':
        s = s.replace('const mid = ir.fns','const midValues = ir.fns').replace('values: { whole, mid, machine:', 'values: { whole, mid: midValues, machine:')
    if file == 'apps/workbench/src/js/pipeline.ts':
        s = s.replace('const slots = [...strategy.steps()];\n    for (const s of slots)', 'for (const s of strategy.steps())')
        s = s.replace('strategy.disable(s.slot)', 's.disable()')
        s = re.sub(r'\bs\.slot\b','s.id',s)
        s = s.replace('tk.instrument(tracer.instruments(), () => optimizeMid(ir, {}, strategy, e => {','strategy.observe(e => {')
        s = s.replace('visits.set(e.slot, v);\n    }));','visits.set(e.slot, v);\n    });\n    tk.instrument(tracer.instruments(), () => strategy.run(ir));')
    if file == 'apps/c/test/compile.test.ts':
        s = s.replace("mid.standard.derive('audit').disable('module/inline')\n    .before('function/licm', ", """mid.standard.derive('audit');
  midPlanChoice.steps().get('module/inline').disable();
  midPlanChoice.steps().get('function/licm').before(""")
    if file == 'packages/mid/test/opt.test.ts':
        s = s.replace("s.before('function/after-licm/gvn', audit)", "s.steps().get('function/after-licm/gvn').before(audit)")
        s = s.replace("""    .replace('function/initial-gvn', 'simplify')
    .after('function/initial-gvn', 'first', 'gvn')
    .disable('function/after-licm/gvn')
""",'')
        s = s.replace('  assert.equal(plan.steps().get(\'audit\').help', """  plan.steps().get('function/initial-gvn').replace('simplify').after('first', 'gvn');
  plan.steps().get('function/after-licm/gvn').disable();
  assert.equal(plan.steps().get('audit').help""")
        s = s.replace('assert.deepEqual(plan.steps().describe(), describeMidPlanChoice(plan));', """assert.equal(plan.steps().describe().find(s => s.id === 'audit')?.whenChanged, 'function/licm');""")
        s = re.sub(r"plan\.(before|after)\('([^']+)', ", r"plan.steps().get('\2').\1(", s)
        s = s.replace('duplicate Mid slot', 'duplicate step').replace("plan.disable('missing'), /unknown Mid slot/","plan.steps().get('missing'), /no step/")
        s = s.replace("if (!skip) plan.disable('function/licm').disable('module/inline');","""if (!skip) {
      plan.steps().get('function/licm').disable();
      plan.steps().get('module/inline').disable();
    }
    plan.observe(e => events.push(e));""")
        s = s.replace('optimizeMid(ir, {}, plan, e => events.push(e))','plan.run(ir)')
    if file == 'packages/backend/test/local-mid.test.ts':
        s = s.replace("mid.standard.derive('edited').disable('function/licm')", "mid.standard.derive('edited').use(p => p.steps().get('function/licm').disable())")
    s = re.sub(r"const (\w+) = (mid\.standard\.derive\(.*)\.disable\('([^']+)'\);", r"const \1 = \2;\n  \1.steps().get('\3').disable();",s)
    s = re.sub(r'optimizeMid\(([\w.]+), \{\}, ([\w.]+)\)',r'mid.plan(\2).run(\1)',s)
    s = s.replace('optimizeMid(', 'mid.standard.run(')
    if file.startswith('packages/mid/'): s = s.replace('optimizeMid','mid.standard.run')
    if old != s: p.write_text(s)
