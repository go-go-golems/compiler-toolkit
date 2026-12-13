# Twice

There are two places to look. The body adds an unknown argument to itself. The caller passes a known value, so it may already contain the answer after optimization.

**Expected result**  `42`

## Follow twice

In Settings, check Profile once and inspect RV32. In Passes, choose Mid lower. Click `f64.add` and read Lineage, then compare `twice#direct` and `main#call` in Output.

## Try an edit

Change `21` to `2.5`. Which part of the listing has to change?
