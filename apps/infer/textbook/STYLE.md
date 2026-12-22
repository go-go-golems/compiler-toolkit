# STYLE.md: the writer's specification for *Building an Inference Compiler*

The voice, the markdown dialect, the figure and sketch contracts and the definition of done are those of
[`os/textbook/STYLE.md`](../../../os/textbook/STYLE.md) (sections 2 to 8, 11 to 14). This file gives what differs.

## The reader

A programmer who reads JavaScript and has school algebra. They have never studied machine learning, compilers or
numerical software. They read in order. Python appears only as the program that made a file or a measurement.

| mathematics | where it is taught |
|---|---|
| matrix product, as a sum over an index | §1.1 |
| a straight line fitted to measurements | §1.4 |
| logarithmic axes | §1.4, at the first figure that uses them |
| rounding of 32-bit floats, error of a sum | §3.5 |

## One running example

The digit network: 64 → 32 → 10, trained by `measure/train.py`, 2,410 weights, 347 of 360 test images right. Its five
operators are always listed in the order `matmul, add, relu, matmul, add`. Chapters 1 to 3 use no other model;
Chapter 4 introduces the second one.

The second network, from Chapter 4 on: pictures of 32 × 32, six convolutions, three matrix products, a shortcut around two
blocks, 9,116 weights, 352 of 360 test pictures right (`tools/make-pictures.py`, `lib/pictures.js`, `lib/network.js`). It is used
in every chapter from 4 to 13 and not explained again. After rewriting it has 32 steps, after fusion 11 kernels, always named
*preparation, convolution 1 to 6, matrix product 1 to 3, average*.

## Conventions

| topic | value |
|---|---|
| kernels and engine code | JavaScript, CommonJS modules in `lib/`; listings are pasted from the file (`<!-- code:lib/x.js#region -->`) |
| shapes | `[rows, columns]`, row-major; a request is `[1, 64]`; a batch of B is `[B, 64]` |
| weights | `W1 [64, 32]`, `b1 [32]`, `W2 [32, 10]`, `b2 [10]` |
| element type | `f32` |
| units | ns below 1 µs, µs up to 1 ms; GFLOP/s; GB/s = 10⁹ bytes per second |
| FLOP | one floating-point addition, multiplication or comparison with zero |
| percentile | nearest rank (`lib/bench.js`) |
| a measured number | comes from `data/*.json`, written by `measure/*`, on the machine §P.5 names; the least disturbed round |
| words | *request*, not query; *operator* in a model, *kernel* for the code, *node* in an ONNX file, *operation* in the IR |
| commands | `minirt build`, `minirt run` |
| index letters | `n` picture, `d` output channel, `c` input channel, `p q` row and column of the result, `i j` in the filter, `k` in a matrix product |
| kernel text | index notation of §6.1: `y[i,j] = sum(k) a[i,k] * b[k,j]`; a read outside its array counts as 0 |
| schedule | one line of words, outermost loop first: `ii:2 jj:16 k i:unroll j:vector` |
| speeds in a listing or sketch | computed in the reader's page; never compared with the book's numbers in the text |

## Numbers that come from measurements (from Chapter 6 on)

A time or speed is never typed into a chapter. It is written as `{{us(fuse.policy.once.us, 0)}}`; `build.js` fills it from
`lib/measured.js`, which `tools/make-measured.js` collects from `data/*.json`. The helpers are in `tools/fill.js`. So a new
measurement needs `node measure/NAME.js && node tools/make-measured.js && node build.js` and no change of the text.

Write sentences that stay true when a time changes by a third: *about twice as fast*, *the two are close together*. The checks assert
such sentences (`e.dot.us < 0.65 * e.float.us`), so that a measurement which contradicts the text stops the build. Counts,
sizes and right answers are exact and may be typed; `checks/NN-*.js` recomputes them.

Every chapter from 4 on opens with the map as Figure N.0 (`figs/NN/map.js`, one line that calls `figs/_map.js`), and ends before
*Toward a reusable API* with *Where the compiler stands*: a `$ minirt time pictures.onnx --chapter N` block that contains
`{{stand(N)}}`. `lib/stages.js` builds the engine of each chapter; `measure/progress.js` times them all in one run.

All kernels are timed through `measure/quick.js`. It times a fixed loop before and after each sample and drops the sample if the
machine was not at its full speed. Never compare a number from it with one that was taken without it.

Listings: at most 68 characters per line, so that they fit the column at 1440 px without scrolling.

## Files

`chapters/`, `figs/`, `sketches/`, `checks/`, `glossary/`, `refs/`, `review/` as in `os/textbook`. `measure/` holds the
programs that produced `data/`. `lib/digits.js` and `lib/wasm-kernels.js` are generated.

    node tools/book.js paste            # figures and listings into the chapters
    node tools/book.js check --figs     # dialect, links, term order; PNGs in ../../../os/textbook/harness/_figs
    node tools/book.js claims           # checks/*.js
    node build.js                       # dist/index.html
