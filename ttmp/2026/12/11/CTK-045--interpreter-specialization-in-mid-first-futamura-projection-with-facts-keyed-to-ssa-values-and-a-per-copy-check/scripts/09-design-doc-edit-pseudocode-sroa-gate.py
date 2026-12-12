# CTK-045: added the pseudocode (§3.2), §3.8 (abstract memory against scalar replacement) and §10 (tests and gate) to design-doc/01. Usage: python3 09-….py DESIGN_DOC.md
import sys
p=sys.argv[1]; s=open(p).read()
def rep(a,b):
    global s
    assert a in s, a[:80]
    s=s.replace(a,b,1)
rep("""Splitting the computation this way means phase 2 never has to revise a block it already emitted,""","""In pseudocode, for one call `interp(c₁, …, d₁, …)` whose constant arguments are `c` and dynamic ones `d`
(`spec/specialize.ts`: `specializeCall`, `Spec.explore`, `Spec.emit`):

```text
specializeCall(call):
  inline small and always_inline callees into interp          # R0, once per interpreter
  leaders ← keyGraph(explore(call, split = off at markers))   # probe: key values reached from ≥ 2 key values
  nodes   ← explore(call, split, leaders)                      # phase 1
  if a key was not constant, or |nodes| > maxCopies: refuse(call, reason); return
  emit(nodes) into the caller; the call's result ← the value its `ret` copies pass   # phase 2

explore(call, split, leaders):
  entry ← node(interp.entry, ctx = none, state = arguments ∪ empty regions)
  work ← [entry]
  while work not empty:
    n ← pop(work)
    for each edge (B', state') of evaluate(n.block, n.state):     # folds const ops, loads from
      ctx' ← key value if B' holds spec.key, else n.ctx            # constant data, region accesses;
      t ← find(B', ctx', shape(state'))                            # refines state' on branch edges
          ?? (copies(B', ctx') < limit(ctx', B', leaders) ? new node : the general node of (B', ctx'))
      if join(t.state, state') changed t.state: push(work, t)
  return the nodes

emit(nodes):
  for n in reverse postorder:
    block(n) ← params for n's dyn values (none if one edge enters n)
    evaluate(n.block, n.state) again, emitting each dyn op; each edge passes the target's dyn values
```

`limit` is `split` inside a key value, 1 at a leader, and unbounded before the first marker (section 3.4).

Splitting the computation this way means phase 2 never has to revise a block it already emitted,""")
rep("""## 4. Facts keyed to SSA values""","""### 3.8 Abstract private memory, compared with scalar replacement afterwards

Two designs turn the interpreter's operand stack into SSA values. The one built keeps private memory *abstract during
specialization*: a region is a list of entries, a store at `ptr(r, off)` replaces an entry, a load reads it, and the
entries that are dynamic become block parameters in phase 2. The other would emit the stack as a real frame slot with
real loads and stores, and leave the promotion to a scalar-replacement pass (SROA, mem2reg) in `optimizeMid`.

The second needs every address into the stack to be a constant offset *after* specialization, which it is, but mid has
no such pass for frame slots yet, and a general one must prove what the specializer already knows: the specializer
computes every address as `ptr(r, off)` with a constant `off`, so it knows which accesses touch which entry without any
alias analysis. Keeping the entries abstract also lets the specializer *fold* through the stack: a tag pushed as
`const(INT)` by one handler is read as `const(INT)` by the next, and its test folds during specialization, which
scalar replacement after the fact would leave to a later `simplify` across block parameters. The cost is
materialization (section 3.7): where the region's address leaves the abstract world (a call that takes it), the pass
must write the region out and read it back, which SROA would get by leaving the slot in memory. A general slot
promotion remains a useful pass for every front end; this one does not depend on it.

## 4. Facts keyed to SSA values""")
s=s.rstrip()+"""

## 10. Tests and the gate

The tests that cover the pass are ordinary workspace tests, so the repository's gate configuration selects them
without a ticket script (no `gate/` folder in this ticket, nothing linked):

| test | what it checks | time |
|---|---|---|
| `packages/mid/test/values.test.ts` | facts fold the overflow test and are reported; no fact, no fold; facts do not follow `replaceWith`; `rangeOf` through refine and extends; `assertFacts` traps; `legalizeMid` drops refine; duplicate parameters merge | under 1 s |
| `apps/c/test/specialize.test.ts` | the toy: outputs equal to `-fno-specialize`, the shape of `sum`, `negsum`'s one materialization, every copy checked; a mutated copy is named by the check; the tagged toy: outputs, refines, facts validated, `onFact` folds, one 64-bit equality left | about 20 s |

Both run with `TK_CHECKS` off and on inside `npm test` of their workspace. Native outputs and instruction counts come
from the ticket's `scripts/04-native-and-callgrind.sh` (laptop, reported, not gated).

Since the change reaches `packages/mid`, it reaches every compiler and apps/js. Following the user's "minimal testing"
instruction for this ticket, the only gate request is one checkpoint on the final tree, native only:
`npm run gate -- checkpoint --base 8be63b2` (37 demands: the tests of every reached workspace on x86-64 and the JS
ones on AArch64, spec native, the three C corpora, bench and bench-js checksums, the real-world programs SQLite, Lua,
zstd and Doom natively, the JS ladder, GC stress, JS programs). A first submission (r4332) was cancelled before running
when CTK-JS-020's requirements changed packages/mid again; the checkpoint of record is **r4412** on commit 8d9c67d.
"""
open(p,'w').write(s+"\n")
