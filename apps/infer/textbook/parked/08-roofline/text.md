<!-- Parked after the first student review (review/02-notes.md, H1 and H2). For Chapter 8, the first with a memory-bound kernel.
Before using it: replace the R = 1..8 measurement by a kernel whose points follow the line, or explain what else R improves
(the loads and stores of y are shared by more arithmetic); call the bandwidth something other than B; and say that P is
WebAssembly's limit. figure.js and sketch.js belong to it; the measurements are in data/js.json (read, rows, peak). -->

The second limit is the rate at which numbers arrive from memory, the **bandwidth**. Between the processor and its main memory sit **caches**, small and fast memories that keep copies of recently used data. Reading an array repeatedly shows them:

| size of the array | read from | bandwidth |
|---|---|---:|
| 256 KB | the core's own cache | 66 GB/s |
| 16 MB | a cache shared by many cores | 30 GB/s |
| 64 MB | the shared cache and main memory | 26 GB/s |

> **Careful.** A first version of this measurement reported 70 GB/s for 64 MB, faster than the core's own cache. The array had been allocated and never written, and the operating system backs such an array with a single page of zeros that is mapped again and again. The program was reading the same 4 KB from the cache. Write to memory before you time reading it, and distrust a result that is better than it can be.

Whether bandwidth matters depends on how much arithmetic a kernel does with each byte it reads. That ratio is its **arithmetic intensity** I, in FLOP per byte. If the kernel does I FLOP with each byte and bytes arrive at B per second, it cannot do more than I · B FLOP per second. Nor can it exceed P:

$$ \text{speed} \le \min(P,\; I \cdot B) . $$

A kernel for which P is the smaller limit is **compute-bound**, and one for which I · B is smaller is **memory-bound**. Williams, Waterman and Patterson drew this inequality as a chart and called it the roofline ([Williams et al., 2009](lab:demo?id=roofline)): the speed of a kernel is a point somewhere below the line.

The matrix product X · W shows how a program can move along that line. With one row in X, each weight is read from memory, used for one multiplication and one addition, and not needed again: 2 FLOP for 4 bytes, an intensity of 1/2. With R rows processed together, each weight is read once and used R times, so the intensity is R / 2. The weights are the same and the FLOP per row are the same. Here W is 4,096 × 4,096, 64 MB, far larger than the core's own cache:

| rows together, R | intensity | speed |
|---:|---:|---:|
| 1 | 0.5 | 4.0 GFLOP/s |
| 2 | 1 | 6.3 GFLOP/s |
| 4 | 2 | 7.6 GFLOP/s |
| 8 | 4 | 12.7 GFLOP/s |

<!-- fig:01-overhead/roofline -->

**Figure 1.5.** The roofline of the book's machine: speed against arithmetic intensity, both logarithmic. The sloped part is the bandwidth limit I · B, once for main memory (solid) and once for the core's cache (dashed). The flat part is the arithmetic limit P. The red points are X · W with 64 MB of weights. Going from one row to eight makes the same product 3.2 times as fast per row. The white points are the same kernel with weights that fit in the cache. Points lie below the line because the line leaves out everything else a kernel does.

This is the second reason that batches raise throughput: they spread the cost of reading the weights as well as the overhead. The digit network's weights take 9.4 KB and stay in the cache, so its arithmetic is compute-bound, and its kernels need vector instructions rather than fewer reads. The networks of Part V have hundreds of megabytes of weights, and for them the sloped line decides.

> **Try it.** In [the roofline sketch](lab:sketch?id=01-overhead/roofline&rows=1), raise `rows per pass` and watch the limit and the measured point. Find the R at which memory stops being the limit. Then set `machine` to `this one` to measure your own processor, which takes about a second.

