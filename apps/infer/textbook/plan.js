// plan.js: the book's parts and chapters, and for each written chapter the terms it needs and defines.
// Running this file asserts that every term is defined once, before any chapter needs it.
const assert = require('assert');
const ch = (n, slug, part, title, about, needs = [], defines = []) => ({ n, slug, part, title, about, needs, defines });
const plan = {
  id: 'infer',
  title: 'Building an Inference Compiler',
  subtitle: 'from an ONNX file to generated kernels',
  search: 'An executable textbook that builds an inference compiler like TensorRT from the ground up. Part I measures where a request spends its time, reads an ONNX file, writes an engine file and runtime, and builds an intermediate representation with shape inference, a verifier, a reference interpreter and random differential tests. Runnable sketches sit on a bench beside the text.',
  parts: [
    { id: 'I', title: 'A correct engine on the CPU' },
    { id: 'II', title: 'Fast kernels' },
    { id: 'III', title: 'Choosing by measurement' },
    { id: 'IV', title: 'The runtime' },
    { id: 'V', title: 'Real models' },
  ],
  chapters: [
    ch(0, '00-preface', 'I', 'How to read this book', 'What the book builds, how to use the bench, and the conventions every chapter shares.', [], ['bench', 'sketch']),
    ch(1, '01-overhead', 'I', 'What an inference compiler does', 'Where the time of one request goes, how to measure it, and what is known before the first request arrives.', ['bench', 'sketch'],
      ['tensor', 'shape', 'inference', 'operator', 'weight', 'FLOP', 'framework', 'kernel', 'eager execution', 'latency', 'warm-up', 'percentile', 'tail latency', 'batch', 'throughput', 'overhead', 'build phase', 'run phase', 'engine', 'engine file', 'runtime', 'inference compiler', 'fusion', 'vector instruction', 'WebAssembly', 'cache']),
    ch(2, '02-engine', 'I', 'The smallest complete engine', 'From a file PyTorch wrote to an answer: a plan, a loop that runs it, an order for the nodes, an engine file and a runtime.',
      ['tensor', 'shape', 'operator', 'weight', 'kernel', 'build phase', 'run phase', 'engine', 'engine file', 'runtime', 'fusion', 'overhead'],
      ['ONNX', 'serialization', 'varint', 'node', 'initializer', 'operator set', 'topological order', 'execution plan', 'buffer', 'alignment', 'tolerance']),
    ch(3, '03-ir', 'I', 'An IR that can be checked', 'Values, types, shape inference, a verifier, a reference interpreter and random tests that catch wrong compilers.',
      ['node', 'initializer', 'execution plan', 'kernel', 'shape', 'tolerance', 'topological order'],
      ['intermediate representation', 'value', 'static single assignment', 'tensor type', 'shape inference', 'broadcasting', 'invariant', 'verifier', 'reference interpreter', 'semantically equivalent', 'rounding error', 'absolute tolerance', 'relative tolerance', 'differential testing']),
    ch(4, '04-rewrite', 'I', 'Rewriting the graph', 'A second network, rules that remove work no request needs, and random networks that catch wrong rules.',
      ['node', 'weight', 'intermediate representation', 'semantically equivalent', 'verifier', 'reference interpreter', 'tensor type', 'absolute tolerance', 'execution plan', 'buffer', 'kernel'],
      ['convolution', 'padding', 'channel', 'batch normalization', 'residual connection', 'use–def chain', 'rewrite rule', 'pass', 'constant folding', 'dead code', 'common subexpression elimination', 'fixed point', 'canonical form', 'phase-ordering problem', 'equality saturation']),
    ch(5, '05-gpu', 'II', 'The GPU as a compile target', 'Four kernels by hand: threads that move together, lines of memory, barriers, and what a launch costs.',
      ['kernel', 'vector instruction', 'cache', 'overhead', 'build phase', 'absolute tolerance'],
      ['thread', 'workgroup', 'synchronization', 'divergence', 'coalesced', 'barrier', 'race', 'device profile']),
    ch(6, '06-loops', 'II', 'Generating kernels from loops', 'From one line of index notation to loops, schedules, vectors, and code for three machines.',
      ['kernel', 'vector instruction', 'cache', 'static single assignment', 'absolute tolerance', 'convolution', 'thread'],
      ['index notation', 'schedule', 'tiling', 'unrolling', 'strength reduction']),
    ch(7, '07-fusion', 'II', 'Fusion', 'Merging operations into one kernel: when it is allowed, and on which machine it pays.',
      ['fusion', 'kernel', 'cache', 'residual connection', 'index notation', 'schedule', 'device profile', 'differential testing'],
      ['epilogue', 'convex']),
    ch(8, '08-matmul', 'II', 'Matrix multiplication and Tensor Cores', 'How often a loaded number is used: tiles for registers, for the cache, for a workgroup, and circuits for tiles.',
      ['FLOP', 'cache', 'vector instruction', 'tiling', 'unrolling', 'schedule', 'epilogue', 'workgroup'],
      ['arithmetic intensity', 'compute-bound', 'memory-bound', 'roofline', 'register tile', 'packing', 'template', 'Tensor Core']),
    ch(9, '09-conv', 'II', 'Convolution: one operator, several algorithms', 'Directly, as a matrix product, with fewer multiplications, or in another memory layout: no method wins everywhere.',
      ['convolution', 'padding', 'channel', 'schedule', 'register tile', 'epilogue', 'rounding error', 'differential testing', 'template'],
      ['im2col', 'workspace', 'Winograd’s method', 'memory layout', 'channels last']),
    ch(10, '10-tactics', 'III', 'Tactics and the auto-tuner', 'Try every way to compute a kernel on the machine at hand: fair timing, few measurements, and a cache for them.',
      ['kernel', 'schedule', 'template', 'warm-up', 'workspace', 'im2col', 'epilogue', 'absolute tolerance'],
      ['tactic', 'timing cache']),
    ch(11, '11-graph', 'III', 'Choosing for the whole graph', 'Kernels that want different memory layouts, conversions between them, and an exact choice for all kernels together.',
      ['tactic', 'memory layout', 'channels last', 'Winograd’s method', 'residual connection', 'fusion', 'index notation'],
      ['reformat', 'greedy', 'dynamic programming', 'state', 'lower bound']),
    ch(12, '12-quant', 'III', 'Reduced precision and quantization', 'How many bits a network needs: shorter formats, scales, calibration, and two operations that say where precision is lost.',
      ['rounding error', 'verifier', 'reference interpreter', 'constant folding', 'channel', 'Tensor Core', 'pass'],
      ['scale', 'quantization', 'clipping', 'calibration', 'per-channel']),
    ch(13, '13-qdq', 'III', 'Compiling quantized graphs', 'Moving quantization through a graph.'),
    ch(14, '14-memory', 'IV', 'Planning memory', 'Lifetimes, offsets and one arena.'),
    ch(15, '15-file', 'IV', 'The engine file and the runtime', 'Versions, compatibility and trust.'),
    ch(16, '16-streams', 'IV', 'Streams, captured graphs and batching', 'Overlapping work and serving many requests.'),
    ch(17, '17-dynamic', 'IV', 'Dynamic shapes', 'Shapes that are known only at run time.'),
    ch(18, '18-partition', 'V', 'Models the compiler does not fully support', 'Splitting a graph between the compiler and the framework.'),
    ch(19, '19-transformers', 'V', 'Transformers and generation', 'Attention, a key–value cache and a loop.'),
    ch(20, '20-validate', 'V', 'Validating and measuring the finished engine', 'What to report, and against what.'),
  ],
};
const definedIn = new Map();
for (const c of plan.chapters) for (const t of c.defines) { assert(!definedIn.has(t), `${t} is defined in two chapters`); definedIn.set(t, c.n); }
for (const c of plan.chapters) for (const t of c.needs) { assert(definedIn.has(t), `${c.slug} needs ${t}, which no chapter defines`); assert(definedIn.get(t) < c.n, `${c.slug} needs ${t} from a later chapter`); }
module.exports = plan;
if (require.main === module) console.log(`plan.js: ${plan.chapters.length - 1} chapters, ${definedIn.size} terms, in order`);
