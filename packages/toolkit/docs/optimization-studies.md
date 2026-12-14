# Studying a pass across modules

Use this workflow when a compiler spends time in a pass whose effect is unclear.
It applies to synchronous toolkit passes on any IR. A pass can report a change by
its return value or by changing the target revision. This is evidence about the
transformation. A workload and a correctness check are needed to establish whether
the transformation benefits a particular program.

## Count applications separately from changes

Start with a single module and a fixed compiler setup. `tk.instruments.time()`
already observes passes, nested passes, lowerings and stages. With no configuration
it groups completed applications by name. Give it a key function when two visits
to the same pass play different roles.

```js
import { tk } from '@go-go-golems/compiler-toolkit'

function measure(label, build) {
  const times = tk.instruments.time()
    .doc({ summary: 'Completed applications by module, occurrence and pass.' })
    .groupBy(e => JSON.stringify([label, e.slot ?? null, e.name]))
  const result = tk.instrument(times, build)
  return { result, rows: [...times.passes.values()] }
}
```

The caller supplies `label`. A meaningful module might be one translation unit,
one linked application or one query. Use the actual optimization unit. A
whole-program optimizer may have combined many source files before a pass runs.
Attributing its cost to just one source file would need separate evidence.

Each row contains `runs`, `changed`, inclusive milliseconds `ms` and exclusive
milliseconds `self`. `runs - changed` counts executions reporting no change.
An absent row means no completion was observed. The step may have been disabled,
guarded, skipped by an instrument, reused from a checkpoint, or never requested.
Look at the plan and replay result before deciding which. A pass over a module
may invoke a function body once per function. Include the function name in the
key if that distinction matters. Only self times can be added across parent and
child steps without double counting.

## Compare a concrete variant

These two modules use the same integer IR and different argument patterns.
Both contain an addition. Only one can be folded. Folding exposes dead constants,
so removing the first pass can affect the next pass too.

```js
const ints = tk.ir('i32').use(tk.frag.cfg)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })

function input(constant) {
  const m = ints.module()
  m.fn('entry', ['x'], (b, x) => b.ret(b.add(constant ? b.const(40) : x, b.const(2))))
  return m
}

const original = tk.pipeline('standard', ints).use(tk.std.fold, tk.std.dce)
const variant = original.derive('omit fold').remove('fold')

function study(label, source) {
  const run = plan => measure(label, () => source.clone().apply(plan))
  const base = run(original)
  const edit = run(variant)
  for (const x of [0, 40, 2147483647]) {
    const expected = source.run('entry', [x])
    for (const sample of [base, edit]) {
      if (sample.result.run('entry', [x]) !== expected) throw Error(label)
    }
  }
  return { base, edit }
}

const folded = study('literal', input(true))
const dynamic = study('argument', input(false))
```

The test inputs exercise the additive offset, the value equal to the literal,
and signed wraparound. A comparison that only used 40 could not distinguish the
two definitions. The number of IR values gives a small local check. It cannot
establish machine-code size, let alone speed. A fresh clone protects the input.
Measure an uninstrumented build separately to include work outside the pass
callbacks and avoid charging instrumentation overhead to the release build.

## Repeat a pass and reuse a prefix

`pipeline.remove(name)` edits every occurrence. For a controlled comparison of
a single visit, identify it separately. A pipeline uses decimal positions for
instrumentation by default. Those positions change after a deletion. Name the
occurrences explicitly in a replay owner when comparing edited plans.

```js
const twice = original.use(tk.std.fold)
const owner = tk.replay(input(true))
const full = measure('literal', () => owner.run(twice, {
  slots: ['early', 'cleanup', 'late'], keep: 'all',
}))
const shorter = measure('literal', () => owner.run(original, {
  slots: ['early', 'cleanup'], keep: 'all',
}))
// shorter.result.reused === 2
// shorter.rows is empty because neither retained step executed again.
```

An editor needs replay latency. A compiler policy needs cold builds. Run both.
Count prefix reuse separately from pass changes. Keep the original pass objects
and slot identities stable. Replace the owner when source, target facts, mutable
metadata, training profile, or the meaning of captured callbacks changes.

A compiler with its own control flow can use `tk.changes(pass, target, slot)`.
The returned boolean is the same decision used by `tk.ifChanged`. For example, an
optimizer can run a cleanup only when a preceding pass changed a function.

```js
const m = input(true)
const local = measure('literal', () => {
  const fn = m.fn('entry')
  if (tk.changes(tk.std.fold, fn, 'simplify/early')) {
    tk.changes(tk.std.dce, fn, 'cleanup/after-fold')
  }
})
```

The instrument sees these calls through the same `PassEvent.slot` that it sees
when a replay owner applies a pass. An explicitly named nested step supplies its
own slot. The enclosing scope resumes after the nested call. A plain nested
pipeline keeps the enclosing occurrence. The trace also records the slot next
to the printed step. It does not need to infer identity from order or elapsed
time.

## Make a decision per optimization unit

1. **Declare the comparison.** Fix the compiler revision, input set, target, flags,
   profile, optimization unit and required preparation. Define the reference result
   and your objective. An edit-time build and a release build can have different
   objectives.
2. **Survey.** Collect per-occurrence self time, counts and changes. Inspect
   expensive no-change visits first. Include expensive visits with many changes
   if those changes do little for the final program.
3. **Ablate one optional occurrence.** Build the original and a variant that omits
   that visit on independent inputs. A conditional cleanup may disappear with its
   parent. Record what actually ran. Keep validation, root placement, legalization
   and other mandatory work intact.
4. **Check behavior.** Compare all relevant observations, including traps, side
   effects and multi-value results. Recheck the entire chosen combination.
   Two individually useful omissions can interact.
5. **Measure costs.** Alternate order on the same target and isolate timing from
   unrelated workloads. Keep compile latency, peak memory, emitted code size and
   program runtime separate. Compare paired samples and their spread. A noisy
   difference is inconclusive.
6. **Validate the rule.** Reserve inputs that were not used to choose edits. Prefer
   the existing plan when the effect does not repeat. Record a decision together
   with its evidence and scope. Revisit it after compiler, target or workload changes.

For example, a build driver can accept a reviewed set of plan choices as a
function. This preserves the compiler's explicit semantic obligations.

```js
const policy = new Map()
function compile(unit, source) {
  const choose = policy.get(unit)
  const plan = choose ? choose(original) : original
  return source.clone().apply(plan)
}
// A possible edit, after qualification on the intended workload.
policy.set('argument', plan => plan.derive('argument').remove('fold'))
const result = compile('argument', input(false))
```

The toolkit supplies the observation and execution machinery. The choice of corpus,
runner, metric weights and accepted trade-offs belongs to the experiment. A compiler
can reject edits to mandatory steps. Typed already labels the two folds `1:fold`
and `4:fold`. Mid uses labels such as `function/initial-gvn` and
`function/after-licm/gvn`. An ordinary pipeline needs neither compiler.
