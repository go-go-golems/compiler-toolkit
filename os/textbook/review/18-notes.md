# Review notes: Chapter 18 (from review/partIVa-newcomer.md: 1 high, 5 medium, 10 low, and the progression items for Chapter 18)

## High
- 18-H1 (fix): OS-9b's world differs from Chapter 16's, and the chapter now says so where it starts (§18.1) and again in §18.5: the two nodes share no name space, `/home/ada/log.txt` is stored on `alpha`, where `wc` starts, and `beta` may hold a replica (`world({ replicas })`). §18.5 compares the replica row with Chapter 16's `transfer` run, which also had the file next to the process: both make 15 round trips, all console output.
- Related change: OS-9b's console proxy message had silently become 7 bytes shorter than Chapter 16's `CWRITE` (18-L10). It now has the same size (16-byte call, 13-byte reply), so the replica row costs 15,435 µs, the same as Chapter 16's `transfer` run, and the no-replica row 23,899 µs. The text, the walkthrough and the check are updated.

## Medium
- 18-M1 (fix): the captured-state row of §18.1 includes memory ("and the 32 bytes of its buffer that differ from its initial memory"), and one sentence maps Chapter 16's split (memory, registers, communication state, kernel context) onto this chapter's four parts.
- 18-M2 (fix): the first row of the §18.3 table is labelled "Chapter 16's strategy, in OS-9b's encoding", with a sentence giving Chapter 16's own encoding (66,101 bytes). The key point compares like with like: 195 bytes of state against 65,687 with all memory, and 781 bytes on the link against 66,273.
- 18-M3 (fix): §18.3 says that without a manifest the image carries the list of hashes inside itself (32 bytes for each of the three parts), so the code is 515 bytes instead of 419; that the 194 bytes of manifest and answer are partly won back (96); "asking saves 417 bytes net, the 515 bytes of code less 98 of manifest and answer"; and "it pays in bytes whenever those parts are larger than the manifest and the answer" replaces "it always pays in bytes".
- 18-M4 (fix): §18.4 says exactly what is 4 bytes: every count and value; status and the pending result count are 1 byte each; memory starts with a 1-byte mode and a 4-byte size; locals and open blocks each have a count.
- 18-M5 (fix): before the checklist of §18.6, five definitions: value stack, stack base, result count, pending result, type stack (pointing to §1.5), with open blocks pointing to §16.6; "immutable global" is glossed in the rule.

## Low
- 18-L1 (fix): "function 5 (imports are numbered first, so `wc`'s two functions are 4 and 5)".
- 18-L2 (fix): "`Static τ`, the type of a static pointer to a value of type τ".
- 18-L3 (fix): "A Scheme *port*, an open stream such as a file, …".
- 18-L4 (fix): the sketch's `label` forgery now moves the same block as the table (open block 2, `block $scanned`), and the Try it says so.
- 18-L5 (fix): Figure 18.2 labels the sum "globals, stack and frames".
- 18-L6 (fix): the condensed `migrate` has the MANIFEST, WANT, IMAGE and ACK messages on their own lines, `from` and `dst` declared, and `concat` instead of `+`; a sentence names what `ask: false` changes and what each helper does.
- 18-L7 (fix): "each tick does one chunk of `wc`'s work".
- 18-L8 (fix): glosses for WAMR and WasmEdge (WebAssembly runtimes that run outside the browser, in their interpreting modes), ahead-of-time (a compiler that compiles the whole module before it runs), and stable points (places in the program, such as calls, where the compiler has inserted code that saves the state; the MVVM preprint does not define the term further, so the gloss stays with what its examples show).
- 18-L9 (fix): §18.8 names the proposal as WasmFX when it first cites it.
- 18-L10 (fix): see the related change under 18-H1: the message sizes now match Chapter 16's.

## Progression items for Chapter 18
- The function index space with imports first: 18-L1.
- The frame vocabulary: 18-M5 and 16-M4.
- §17.9's claim that Chapter 18 extends OS-9: §18.7 now says that OS-9b is Courier's second half on OS-1-style kernels, without channels, because what moves here is a program with files and a console.

## Also fixed
- The sketch's forgeries assumed a frame and crashed for `tally`, which has none between ticks; each now leaves a frameless state alone except `memory` and `lines`.

## Declined
None.
