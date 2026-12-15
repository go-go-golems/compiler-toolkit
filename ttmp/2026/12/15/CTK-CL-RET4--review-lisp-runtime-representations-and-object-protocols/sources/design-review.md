# Review of the initial runtime comparison guide

I read the complete first draft with the ticket tasks and source baseline at `aa14f52`. This is a design review. The proposed Gate runs are outstanding.

## Reader comprehension

- Explain what an effective method plan saves and how one can be retained after invalidation.
- Show the minimal API calls that make heap statistics meaningful. Separate publish, collect and release.
- Illustrate at least one graph numerically. Distinguish tracing a field from treating every bit pattern as a pointer.

## Technical corrections and revision plan

- `__collections` is observed after entry in the current Scheme test. A positive value by itself cannot locate a poll within a graph case. Require an observation at both ends of the critical interval or explicit ticket instrumentation.
- Keep the class layout and slot assumptions in the proposed section. Explain how a change of description can lose on small objects even with faster slot access.
- Define a concrete result format and a decision when retention and time disagree. Avoid conflating the Scheme heap budget with total process memory.
- The layout table agrees with `vectorPrimitive` in `apps/scheme/src/vectors.ts` and the Lisp `firstStrong` table. Earlier storage numbers agree with the ordinary rows of RET1's before and after files.
