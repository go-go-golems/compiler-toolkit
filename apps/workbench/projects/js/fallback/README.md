# Zero is a reading

A sensor that reports zero is working. A sensor that reports null needs a fallback. The operator skips its right side unless the left side is null or undefined.

**Expected result**  `[0,12,9]`

## Follow read

Open CFG and find the two paths supplying the return value. Inspect the branch condition in Ign.

## Try an edit

Replace `??` with `||`. Which call now treats a real measurement as missing?
