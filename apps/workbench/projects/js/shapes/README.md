# Two shapes, one property

The property names match but the insertion order differs. A fixed field offset that worked for the first object need not describe the second.

**Expected result**  `[12,30]`

## Follow area

In Bytecode compare the two named loads. In TJS look for the path that reads a property when its layout is unknown. Browser profiling conservatively skips object shapes.

## Try an edit

Construct both objects in the same order. For a Node profile, capture this example with `--train` and import it from Settings.

## Inspect allocations

Choose the Lab layout and **Record profile** for this trusted example. In Allocations, look for two object literal locations, each executed once. Both literals have two properties. Their locations distinguish them. These counts come from running the source during training. They do not measure heap bytes or the allocations left in native code. Two calls to `area` are insufficient to make a hot numeric loop. Try the Hot call project for a pass experiment.
