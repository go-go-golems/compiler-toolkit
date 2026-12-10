// octane-run.js — after the shim and a benchmark file: each registered benchmark set up, run N times, a checksum of
// its state printed (__checksum, defined per program before this file), then torn down.
for (var b = 0; b < __benchmarks.length; b++) {
  var bm = __benchmarks[b];
  bm.setup();
  for (var i = 0; i < N; i++) bm.run();
  console.log(bm.name, N, typeof __checksum === 'function' ? __checksum(bm.name) : '');
  bm.tearDown();
}
