# Mandelbrot escape times

Starting at zero, each step squares a complex number and adds the point. Stop when the squared magnitude exceeds four or the iteration budget runs out. Reaching the budget alone proves no membership result.

**Expected result**  `[12,12,3,2]`

## Follow escape

Compare the loop tests in CFG. Inspect RV32 for floating-point helpers and compare with x86-64. Check where the old x stays alive until the update of y.

## Try an edit

Try `escape(-0.75, 0.1, 12)`, then raise the budget to 64. Why do the answers differ?
