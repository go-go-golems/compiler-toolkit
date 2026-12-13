# Two independent counters

Both returned functions use the same instructions. Each invocation of counter creates its own storage for value. The third call touches only b.

**Expected result**  `[11,12,101,13]`

## Follow counter

Find the closure creation in counter. Switch the IR function picker to the nested function and trace where it reads and writes value.

## Try an edit

Change `const b = counter(100)` to `const b = a`. Now predict the third and fourth results.
