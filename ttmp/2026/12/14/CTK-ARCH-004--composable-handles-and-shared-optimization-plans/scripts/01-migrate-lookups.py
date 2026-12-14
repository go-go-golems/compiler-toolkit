"""One-time migration from e592c86. Run from the repo root before migrating schedules."""
from pathlib import Path
from subprocess import check_output
import re

for raw in check_output(['git','ls-files','packages','apps'],text=True).splitlines():
    p=Path(raw)
    if p.suffix not in ['.ts','.md'] or 'docs/design.md' in raw: continue
    old=p.read_text()
    s=old.replace('.stageNamed(','.stages().get(').replace('.opNamed(','.ops().get(')
    s=s.replace('source.opNamed','source.ops().get')
    if raw.startswith('packages/toolkit/src/'):
        s=s.replace('.ops.get(','.ops().get(').replace('.ops.has(','.ops().has(')
        s=re.sub(r"(\.ops\(\)\.get\([^)]+\))!",r"\1",s)
        s=s.replace('.opNames', '.complete().map(op => op.name)')
    if raw.endswith('cursor.ts') and '...ir.complete()' in s:
        s=s.replace('      throw new TypeError(\n        `${ir.name} has no op', '      const names = ir.complete().map(op => op.name);\n      throw new TypeError(\n        `${ir.name} has no op')
        s=s.replace('...ir.complete().map(op => op.name)', '...names').replace('ir.complete().map(op => op.name).join', 'names.join')
    if raw.startswith(('packages/mid/', 'packages/backend/src/rv32/legal/','apps/wasm/test/rv32-legalize')):
        s=s.replace('.ops.has(','.ops().has(')
        s=re.sub(r'for \(const \[name, op\] of (ir|Mid)\.ops\) \{',r'for (const op of \1.ops()) {\n  const { name } = op;',s)
        if raw=='packages/mid/src/ir.ts': s=s.replace('  const { name } = op;', '    const { name } = op;')
    if raw in ['apps/js/src/ir.ts', 'apps/wasm/test/rv32-legalize.test.ts']:
        s=s.replace('.opNames.filter(','.complete().map(op => op.name).filter(')
    if raw=='packages/toolkit/src/index.ts':
        s=s.replace("export type { StageGraph, Stage }","export type { Collection } from './collection.ts';\nexport type { Op } from './ir.ts';\nexport type { StageGraph, Stages, Stage }")
    if raw=='packages/toolkit/test/types.test.ts':
        s=s.replace('Fn, Module, Stage }','Fn, Module, Stages }')
        s=s.replace('  type Name = \'src\' | \'len\' | \'twice\';','  type Schema = { src: string; len: number } & { twice: number };')
        s=s.replace('  expect<Equal<typeof stages, readonly Stage<Name>[]>>();','  expect<Same<typeof stages, Stages<Schema>>>();')
        s=s.replace('  expect<Equal<typeof length.dependencies, readonly Name[]>>();',"""  const size = stages.filter(s => !!s.label).get('twice').get();
  expect<Equal<typeof size, number>>();
  const source = length.dependencies().get('len').get();
  expect<Equal<typeof source, number>>();
  if (false) {
    // @ts-expect-error the selected stage produces a number
    stages.filter(s => !!s.label).get('twice').set('two');
  }""")
        s=s.replace('g.get(stages[0].name)', 'g.get([...stages][0].name)')
    if raw=='packages/toolkit/test/definitions.test.ts':
        s=s.replace('stages[1]',"stages.get('length')").replace('stages[2]',"stages.get('display')")
        s=s.replace('stages.map(s => s.dependencies)', 'stages.describe().map(s => s.dependencies)')
        s=s.replace('(display.dependencies as string[]).reverse()', 'display.describe().dependencies.reverse()')
        s=s.replace('assert.deepEqual(display.dependencies,', 'assert.deepEqual(display.dependencies().map(s => s.name),')
    if raw=='packages/workbench/src/graph.ts':
        s=s.replace('name: stage.name, dependencies: stage.dependencies, assigned: stage.assigned,\n      runs: stage.runs, label: stage.label, help:', '...stage.describe(), help:')
    if raw=='packages/toolkit/README.md':
        s=s.replace('`opNames`, `opNamed`','`ops().get`, `ops().describe`').replace('`stages`, `stageNamed`','`stages().get`, `stages().describe`')
    if raw=='packages/toolkit/docs/guide.md':
        s=s.replace('Arith.opNames;', 'Arith.complete().map(op => op.name);')
        s=s.replace('choices[0].dependencies;', "choices.get('opt').dependencies().map(input => input.name);").replace('choices[1].help', "choices.get('asm').help")
        s=s.replace('`stageNamed(', '`stages().get(').replace('IR.ops.get(name)','ir.ops().get(name)')
        s=s.replace('`opNames` | the op names, without `param`','`ops()` | ordered operation handles including the implicit `param`. Completion omits `param`')
        s=s.replace('`opNamed(name)`','`ops().get(name)`')
        s=s.replace("`stage.dependencies` | the stage's own name and a copy of its ordered input names", "`stage.dependencies()` | stage name and an ordered view of its input handles")
        s=s.replace('| `stage.assigned`','| `stage.get()`, `stage.set(value)`, `stage.invalidate()` | demand, assign or invalidate the selected stage |\n| `stage.describe()` | detached name, dependency names, runs, assignment and output label |\n| `stage.assigned`')
        s=s.replace('The type `Stage<K>`\ncarries the union of stage names.', 'The type `Stages<N>`\nretains the association of keys with their result types.')
        s=s.replace('The list and each dependency array are detached.', '`handle.get()` gives that same type. `handle.set(value)` and `handle.invalidate()` return the handle.')
        s=s.replace('## 15. The stage graph', '''## 15. The stage graph

`g.stages()`, `ir.ops()` and `plan.steps()` are ordered views. Iterate a view, select with `get(key)`,
test membership with `has(key)`, obtain a restricted view with `filter(predicate)` or use `map(fn)`
and `every(predicate)`. `describe()` returns an array of detached descriptions without requesting help
or executing a compiler. A dependency view retains repeated inputs. A filtered view only looks up its
members. Operation descriptions contain the name, argument count, attribute names and static representation.
Operations stay indexed as definitions are added. Stage and step views capture membership at selection time.
''')
    if s!=old: p.write_text(s)
