# A changing callee

With inc the chain is 3, 4, 5. With double it is 3, 6, 12. Both chains use the same two call sites.

**Expected result**  `[5,12]`

## Follow applyTwice

Find the inner and outer calls in Ign. Inspect the callee operand. Compare the two call sites with the direct call in Twice.

## Try an edit

Replace the second `double` argument with `inc`. Record a fresh profile and check which calls remain after inlining.
