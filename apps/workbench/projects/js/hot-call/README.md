# Inline a hot call

**Run** returns `90`. The ten terms start at zero and end at eighteen. The call inside the loop reaches the compiler's training threshold of ten executions.

## Compare the caller

1. In [Settings](view:settings) check **Profile once** for this trusted example. Click **Inspect RV32**. Choose `sum` in [IR](view:ir).
2. In [Passes](view:passes) find `tjs.inline`. Look for the arithmetic from `twice` inside `sum`. Pin the result.
3. Set **Inline budget** to `0`. Check **Profile once** again and inspect. The compiler reuses the profile while the source and trace selection stay the same. Compare the call with the pinned version. The pass can still change the IR by removing temporary resume information. Check the `call_direct twice` marked `hot`. A call in the generic continuation can remain in both versions.
4. Clear **Eliminate redundant loads** and inspect with profiling again. The step `tjs.eliminate-loads` disappears. That is different from an enabled pass reporting no changes.

## Edit the workload

Change `sum(10)` to `sum(9)`. The new answer is `72`. The call now executes below the inlining threshold. Recording a profile alone cannot make the caller eligible for every optimization.

## Replay in the Lab

Choose the Lab layout and **Record profile** for this trusted example. Select `sum` and `tjs.inline`. Pin the step, set the inline budget to zero and apply the change. Read the decision beside the IR and follow the source location to the listing. Changing this first pass reuses the trained input. Disabling a later pass such as `tjs.eliminate-loads` can also reuse earlier pass outputs.
