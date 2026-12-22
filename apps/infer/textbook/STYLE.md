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
| rounding of 32-bit floats, error of a sum | §3.7 |

## One running example

The digit network: 64 → 32 → 10, trained by `measure/train.py`, 2,410 weights, 347 of 360 test images right. Its five
operators are always listed in the order `matmul, add, relu, matmul, add`. Chapters 1 to 3 use no other model;
Chapter 4 introduces the second one.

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

Listings: at most 68 characters per line, so that they fit the column at 1440 px without scrolling.

## Files

`chapters/`, `figs/`, `sketches/`, `checks/`, `glossary/`, `refs/`, `review/` as in `os/textbook`. `measure/` holds the
programs that produced `data/`. `lib/digits.js` and `lib/wasm-kernels.js` are generated.

    node tools/book.js paste            # figures and listings into the chapters
    node tools/book.js check --figs     # dialect, links, term order; PNGs in ../../../os/textbook/harness/_figs
    node tools/book.js claims           # checks/*.js
    node build.js                       # dist/index.html
