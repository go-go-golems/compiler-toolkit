# Initial native boundary guide review

I read the first draft end to end with the CL-016 proposal and the source at `aa14f52`. The review addresses the comparative method and the limits of the evidence.

## Reader comprehension

- State why a site map includes specific operations, and how the site is observed after optimization.
- Show one concrete, falsifiable candidate beyond reuse of the liveness solver. `homeWords` in Mid is small enough to evaluate directly with site sets.
- Make the source-based hand trace, historical Gate results and prospective native trials distinct.

## Technical corrections and revision plan

- `apps/scheme/test/heap.test.ts` performs two mutations using sibling closures. The draft said one. Correct the expected count and name the terminal observation.
- The scalar caller combines existing APIs. Mark it as proposed for verification, since the existing Scheme native tests use the lower-level host.
- Scheme's collector can reuse an already-valid slot without a fresh store. Compare valid contents, not instruction counts. Separate stable slot assignment from moving-object reloads.
- Avoid suggesting that one world's Core containing heap handles can simply be moved into a second world. Use a compiled unit relocated per world.
- Avoid using the same fixture to choose a transport and demonstrate generality. Reserve a different Scheme result case and a Lisp visitor.
- Clarify timing on uu versus architecture-specific functional checkpoints and define the evidence required for extraction.
