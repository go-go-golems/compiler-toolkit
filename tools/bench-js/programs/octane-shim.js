// octane-shim.js — what an Octane benchmark file expects of base.js, in our own code (tools/bench-js, CTK-JS-016). A
// benchmark file registers its suite with `new BenchmarkSuite(name, reference, [new Benchmark(...)])`; the shim only
// records the benchmarks. Math.random is made deterministic (a 32-bit integer hash of a running seed, as Octane's
// harness does, so that results do not depend on the engine), from the program's constant SEED; `alert` throws, so a
// failed self-check ends the run. N and SEED are put before this file (programs.ts).
var __benchmarks = [];
function Benchmark(name, doWarmup, doDeterministic, deterministicIterations, run, setup, tearDown, rmsResult, minIterations) {
  this.name = name;
  this.run = run;
  this.setup = setup || function () {};
  this.tearDown = tearDown || function () {};
}
function BenchmarkSuite(name, reference, benchmarks) {
  for (var i = 0; i < benchmarks.length; i++) __benchmarks.push(benchmarks[i]);
}
var alert = function (s) { throw new Error(s); };
var performance = { now: function () { return 0; } };
Math.random = (function () {
  var seed = SEED;
  return function () {
    seed = ((seed + 0x7ed55d16) + (seed << 12)) & 0xffffffff;
    seed = ((seed ^ 0xc761c23c) ^ (seed >>> 19)) & 0xffffffff;
    seed = ((seed + 0x165667b1) + (seed << 5)) & 0xffffffff;
    seed = ((seed + 0xd3a2646c) ^ (seed << 9)) & 0xffffffff;
    seed = ((seed + 0xfd7046c5) + (seed << 3)) & 0xffffffff;
    seed = ((seed ^ 0xb55a4f09) ^ (seed >>> 16)) & 0xffffffff;
    return (seed & 0xfffffff) / 0x10000000;
  };
})();
