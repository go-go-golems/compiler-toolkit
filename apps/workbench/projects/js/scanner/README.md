# Scan decimal tokens

Digits extend the current token. A separator commits it and resets the accumulator. Consecutive separators add zero. The final token needs a separate flush.

**Expected result**  `102`

## Follow sumTokens

Use CFG to locate the digit and separator paths. In IR follow value back to the loop header. Find the method call that obtains the character code.

## Try an edit

Remove the last `+ value`. Compare the original string with the same string followed by a space.
