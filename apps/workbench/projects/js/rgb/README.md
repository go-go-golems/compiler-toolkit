# Unpack a pixel

The three bytes of the input are hexadecimal 33, 66 and cc. The shifts move a channel into the low byte. The mask drops all the higher bits.

**Expected result**  `[51,102,204]`

## Follow unpack

In IR follow the middle channel from its shift to the mask and then the array write. Compare the integer operations with the conversion and addition in Twice.

## Try an edit

Try `0xff3366cc`. Why is the alpha channel absent from the result?
