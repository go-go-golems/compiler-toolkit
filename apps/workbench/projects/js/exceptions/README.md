# Recover a failed lookup

The two paths set result differently. Both must increment it exactly once, including the path taken after the call throws.

**Expected result**  `[7,42]`

## Follow lookup

Compare the call in lookup with its exception handler in Bytecode. Follow the normal and exceptional paths to the final addition in Ign.

## Try an edit

Throw `0` instead. Does the handler distinguish an exception from a normal return by testing its truthiness?
