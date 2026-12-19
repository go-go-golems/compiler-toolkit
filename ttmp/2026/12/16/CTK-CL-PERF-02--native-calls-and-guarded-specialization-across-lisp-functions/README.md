# Native calls and guarded specialization across Lisp functions

Remove repeated host transitions for arithmetic helpers whose live definitions can be proved and guarded.

Start with [Keeping arithmetic calls in native code across live definitions](design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md).

- [CTK-CL-PERF-02 overview and dependencies](index.md)
- [Implementation tasks](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Guarded call implementation diary](log/02-guarded-call-implementation-diary.md)
- [RET8 ownership decision, experiments and results](reference/01-ret8-review-of-arithmetic-helper-boundaries-costs-and-qualification.md)
- [Changelog](changelog.md)
