# One operator, two results

Both calls reach the same plus sign. The first adds numbers. The second converts the right operand to text and concatenates.

**Expected result**  `[42,"402"]`

## Follow combine

Inspect the Add instruction in Bytecode. Look up its source position and compare the single operation there with the work in TJS.

## Try an edit

Change `"40"` to `40`. Use Profile once for each version and compare the typed operation. Keep the same function selected.
