# A postfix calculator

Each number pushes one value. An operator pops two and pushes one. This program computes (2 + 3) × 7. The simulated stack is a JS array.

**Expected result**  `35`

## Follow evaluate

Find the interpreter loop in CFG. Follow top around its back edge. Compare the array accesses with the bytecode registers used by the JS compiler itself.

## Try an edit

Try `[2, 3, 7, "*", "+"]`. The same five tokens now compute a different expression.
