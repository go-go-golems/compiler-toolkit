"""Migrate the Mid schedule in 37934e4 to the toolkit Plan."""
from pathlib import Path
import textwrap
p = Path('packages/mid/src/opt/pipeline.ts')
s = p.read_text()
s = s.replace('import { Documented, tk }', 'import { Plan, tk }').replace('Applicable, Help, ModuleOf, Pass, Selection','Applicable, BoundStep, Help, ModuleOf, Pass, Selection, Step')
s = s.replace("MidStrategy = 'standard' | 'baseline' | MidStrategyBuilder", "MidPlanChoice = 'standard' | 'baseline' | MidPlan")
s = s.replace('the passes optimizeMid runs', 'the passes mid.standard runs')
s = s[:s.index('export interface MidOccurrence')] + s[s.index('export interface MidObservation'):]
intro = s[:s.index('/** A slot has')]
params = s[s.index('const maxCallee'):s.index('function checkFunction')]
schema = s[s.index("  add('cleanup'"):s.index('  return steps;')]
fields = s[s.index("  protected settings()"):s.index('  use(fragment:')]
direct = s[s.index('  if (!plan.order.length)'):s.index('// The prefix is unchanged')].strip()
direct = direct[0:direct.index('  const emit')] + """  const emit: Observe | undefined = plan.observers.length
    ? e => { for (const f of plan.observers) f(e); }
    : undefined;
""" + direct[direct.index('  inlineRegion'):]
body = """type Operation = 'inline' | MidFunctionPass;
type Handle = Step<Operation, MidFacts, MidRegion>;
type Visit = BoundStep<Operation, MidRegion>;

""" + params + """class MidPlan extends Plan<Operation, MidFacts, MidRegion, MidSettings> {
  private limit = OPT_MAX_CALLEE;
  private observers: readonly Observe[] = [];
  private constructor(name: string) { super(name); }
  static readonly baseline = new MidPlan('baseline').seal();
  static readonly standard = new MidPlan('standard').schedule().seal();

  // Every dependent pass tests the head's result, even if its previous sibling did nothing.
  private schedule() {
    this.add('module/inline', 'inline', 'inline');
    const add = (region: 'cleanup' | 'function', pass: keyof typeof transforms, name: string,
                 ...after: (keyof typeof transforms)[]) => {
      const id = `${region}/${name}`;
      this.add(id, pass, region);
      for (const op of after) this.add(`${region}/after-${name}/${op}`, op, region, id);
    };
""" + textwrap.indent(schema, '  ') + """    return this;
  }

  protected check(step: Handle, pass: Operation) {
    if (step.region === 'inline') throw new Error('module/inline accepts disable only');
    if (typeof pass === 'string' ? !Object.hasOwn(transforms, pass) : !['run', 'each', 'rules'].includes(pass.kind ?? ''))
      throw new Error(`${step.id} expects a function pass`);
  }
  protected passHelp(pass: Operation, selection?: Selection): Help {
    return typeof pass === 'string' ? { summary: summaries[pass] } : pass.help(selection);
  }
  protected insertionIndex(order: readonly Handle[], anchor: Handle, after: boolean) {
    let i = super.insertionIndex(order, anchor, after);
    // Insert after a head's entire continuation. Siblings of a child inherit its condition.
    if (after) while (order[i]?.whenChanged === anchor.id) i++;
    return i;
  }
  derive(name: string): MidPlan {
    const result = new MidPlan(name);
    this.copyTo(result);
    result.limit = this.limit;
    result.observers = this.observers;
    return result;
  }
""" + fields + """  observe(f: Observe): this { this.observers = [...this.observers, f]; return this; }
  resolve(facts: MidFacts) {
    const { limit, observers } = this;
    return { order: this.bind(facts), maxCallee: limit, observers };
  }
  /** The caller owns the mutable module and performs all mandatory preparation. */
  run(ir: IR, facts: MidFacts = {}): void {
    const plan = this.resolve(facts);
    """ + textwrap.indent(direct, '  ').lstrip() + """
}

export type { MidPlan };
type Schedule = ReturnType<MidPlan['resolve']>;
function select(choice: MidPlanChoice = 'standard'): MidPlan {
  return typeof choice === 'string' ? MidPlan[choice] : choice;
}

"""
tail = s[s.index('// A skipped pass'):s.index('/** Batch compilation')] + s[s.index('// The prefix is unchanged'):]
tail = tail.replace('MidStep','Visit').replace('step.slot','step.id').replace('head.slot','head.id').replace('s.slot === after[i].slot','s.id === after[i].id')
tail = tail.replace(': Plan', ': Schedule').replace('export function midOptimizer(', 'function replay(')
tail = tail.replace('run(strategy: MidStrategy', 'run(strategy: MidPlanChoice').replace('const plan = resolve(strategy);','const plan = select(strategy).resolve(context);')
p.write_text(intro + body + tail + """
export const optimization = { standard: MidPlan.standard, baseline: MidPlan.baseline, plan: select, replay };
""")
p = Path('packages/mid/src/program.ts')
s = p.read_text().replace('export const mid = { program:', 'export const mid = { ...optimization, program:')
p.write_text(s.replace('import ', "import { optimization } from './opt/pipeline.ts';\nimport ", 1))
p = Path('packages/mid/src/index.ts')
s = p.read_text().replace("export * from './opt/pipeline.ts';", """export { OPT_MAX_CALLEE, OPT_PASSES } from './opt/pipeline.ts';
export type { OptOptions, MidFacts, MidPlanChoice, MidPlan, MidSettings, MidFunctionPass, MidObservation, MidRegion } from './opt/pipeline.ts';""")
p.write_text(s)
