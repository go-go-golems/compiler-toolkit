# Euclid’s loop

Each iteration replaces the pair with the divisor and remainder. The remainders are 147, 21 and 0. The last nonzero divisor is the answer.

**Expected result**  `21`

## Follow gcd

In CFG locate the back edge. In IR compare the values passed to the loop header on entry and on the way back. Find where the old divisor becomes the new dividend.

## Try an edit

Swap the arguments. The answer stays the same. How many times does the remainder operation run now?
