# Count a word

The first visit to a letter reads a missing property. The nullish fallback supplies zero. Later visits increment an existing count.

**Expected result**  `[3,2,1]`

## Follow counts

In Bytecode compare the keyed read and write in the loop with the named reads after it. Follow the branch that supplies the first value for a letter.

## Try an edit

Try `"bandana"`. Explain why the result stays the same even though the table gained a key.
