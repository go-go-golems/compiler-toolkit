# Review notes for Chapters 4 to 13: what the revision changes, and what it keeps

From `03-chapters-4-to-13.md` (13 high, 44 medium, 10 low findings, one reader, the first drafts). The numbers are its own.

## The measurements contradicted each other (6a, 7a, 8c, 9a, 9c, 10a, 10f, 11b, 11c, 13a)

Ten findings had one cause. The machine alternates between two speeds, about a factor of two apart, for seconds at a time. Kernels
timed in a slow stretch did not add up to an engine timed in a fast one. `measure/quick.js` now times a fixed loop before and
after every sample and counts only samples at the full speed. Afterwards the sums of the kernels agree with the engines within
about ten percent, convolutions with the same shape get the same winner, and the lower bound of §11.6 is below what it bounds.
The sentences that explained the contradictions away are gone.

| finding | what the text says now |
|---|---|
| 7a | One table with the predicted and the measured time. The model promised a gain that the processor does not show; the text says what the model leaves out, and that the prediction for the H100 is not counted as a result. |
| 10a | The two agree; the text says why they need not. |
| 13a, 13b | dot loses to Winograd's method *with the channels last*. The 8-bit engine now chooses among all recipes and layouts, has its own row, and is slower than the one with 32 bits. The text says so. |

## Structure

| finding | change |
|---|---|
| G1 | The map opens every chapter as Figure N.0. Every chapter from 4 to 13 but the fifth ends with *Where the compiler stands* (Chapter 13: with the table of the whole part), printed by `minirt time pictures.onnx --chapter N`. §6.10 says what the engine file does not hold yet, and which chapter adds it. |
| G2 | §7.7 and §8.6 name the case where the method pays. |
| 4a, 4b | Convolution has two pictures. Batch normalization waits until §4.6, the residual connection until §4.2. The table of all convolutions and matrix products is in §4.1. |
| 4e | Constant folding comes first (§4.3), the story of network 189 stands beside its rule. |
| 5a | The opening says why a chapter about GPUs comes first and where its three ideas return. |
| 5c, 5e | The host's side moved next to the cost of a launch. The product through shared memory follows barriers. |
| 6b, 6f | *Register* is defined in §6.5. Unrolling and vectors are a section, and it ends with the code of the best schedule. |
| 8b | A new section, *Inside a core*, with registers, the delay of an addition, and a cache with its sets, each with a picture. |
| 8f | *Recipe* is introduced in §8.6 with an example. |
| 9b | Walkthrough 9.2 goes through a 4 × 4 picture with numbers before channels and tiles appear. One part of the recipe is printed. |
| 9d | Four more shapes, in all of which the simple rule is wrong. |
| 11a | The opening says that our network is friendly. *Kernels that disagree* is a second, small network in which the fastest kernels do not make the fastest engine. |
| 11d | Figure 11.2 shows the states around one residual connection. |
| 12b, 12c | The four combinations with 4 bits. The lines of IR with quantize and dequantize come before the results. |

## Listings replaced or cut

5d (model of a group), 5f (`profile`), 6c (a drawn tree instead), 6g (Mid), 7b (a short `inline` first, sums later), 13d (`dot` and
`fourSums` in plain JavaScript).

## Notation

7c: tensors in printed kernels are never called like an index, and a sum inside a longer formula has brackets. This changed the
printer, so all chapters agree. 9f: *stride* and *padding* everywhere. 5b: *group* means one thing.

## Closed by a sentence or a corrected number

4c, 4d, 4f, 4g, 4h, 4i, 5g, 5h, 6d, 6e, 6h, 7d, 8a, 8d, 8e, 8g, 9e, 10b, 10c, 10d, 10e, 10g, 11e, 12a, 13c, 13e, 13f, 13g, 13h.

## Declined

- 9d, 13b in part: a column for a second machine. There is only one here, and no number is printed that was not measured.
- What the reader proposed at the end, moving §10.6 to the front of its chapter: the table needs the words of §10.1 and §10.2.
- Making §10.8 (search without a list) a box: it is short, and it answers the question what to do when nobody has written a list.
- G2, a column *pays when* in the running table: the table is the output of a program. The result sections say it instead.
