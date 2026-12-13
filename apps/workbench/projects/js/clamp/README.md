# Clamp a value

One call takes the low exit, one falls through, and one takes the high exit. Predict their order before running.

**Expected result**  `[0,7,10]`

## Follow clamp

Open CFG at the Ign step. Start at the first comparison and follow the edge that reaches the second one. Find the three returned values in IR.

## Try an edit

Pin the function and replace its body with `return x < lo ? lo : x > hi ? hi : x`. Recompile and inspect diff. Where do the paths meet?
