# Two shapes, one property

The property names match but the insertion order differs. A fixed field offset that worked for the first object need not describe the second.

**Expected result**  `[12,30]`

## Follow area

In Bytecode compare the two named loads. In TJS look for the path that reads a property when its layout is unknown. Browser profiling conservatively skips object shapes.

## Try an edit

Construct both objects in the same order. For a Node profile, capture this example with `--train` and import it from Settings.
