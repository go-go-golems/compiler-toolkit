# Recursive Fibonacci

The base cases are 0 and 1. Each larger answer sums the two previous answers. One call has to keep its result alive while the other runs.

**Expected result**  `55`

## Follow fib

In Bytecode locate the two calls. In IR select the first returned value and follow its use by the addition. Inspect the RV32 frame and calls that survive optimization.

## Try an edit

Change the input to 6. Draw the first three levels of calls. Which argument occurs more than once?
