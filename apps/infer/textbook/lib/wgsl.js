// lib/wgsl.js: four GPU kernels written by hand, in WGSL, the language of WebGPU. Sizes are known when the engine is built,
// so they are written into the text as constants.
const sizes = (o) => Object.entries(o).map(([k, v]) => `const ${k} = ${v}u;\n`).join('');
const RELU = `
//#region relu
@group(0) @binding(0) var<storage, read> x: array<f32>;
@group(0) @binding(1) var<storage, read_write> y: array<f32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;                        // which thread am I?
  if (i < SIZE) { y[i] = max(x[i], 0.0); }
}
//#endregion
`;
const TRANSPOSE = `
@group(0) @binding(0) var<storage, read> x: array<f32>;
@group(0) @binding(1) var<storage, read_write> y: array<f32>;
//#region transpose
@compute @workgroup_size(WX, WY)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let column = id.x; let row = id.y;
  if (row < M && column < N) {
    y[column * M + row] = x[row * N + column];
  }
}
//#endregion
`;
const SUM = `
@group(0) @binding(0) var<storage, read> x: array<f32>;
@group(0) @binding(1) var<storage, read_write> y: array<f32>;
//#region sum
var<workgroup> part: array<f32, 256>;   // shared by one workgroup

@compute @workgroup_size(256)
fn main(@builtin(local_invocation_index) t: u32,
        @builtin(workgroup_id) group: vec3u) {
  let i = group.x * 256 + t;
  part[t] = select(0.0, x[i], i < SIZE);
  workgroupBarrier();                   // wait until all have loaded
  for (var half = 128u; half > 0; half /= 2) {
    if (t < half) { part[t] += part[t + half]; }
    workgroupBarrier();                 // wait until all have added
  }
  if (t == 0) { y[group.x] = part[0]; }
}
//#endregion
`;
const MATMUL = `
@group(0) @binding(0) var<storage, read> a: array<f32>;
@group(0) @binding(1) var<storage, read> b: array<f32>;
@group(0) @binding(2) var<storage, read_write> y: array<f32>;
//#region matmul
@compute @workgroup_size(16, 4)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let j = id.x; let i = id.y;           // one thread per result
  if (i >= M || j >= N) { return; }
  var sum = 0.0;
  for (var k = 0u; k < K; k++) {
    sum += a[i * K + k] * b[k * N + j];
  }
  y[i * N + j] = sum;
}
//#endregion
`;
const TILED = `
@group(0) @binding(0) var<storage, read> a: array<f32>;
@group(0) @binding(1) var<storage, read> b: array<f32>;
@group(0) @binding(2) var<storage, read_write> y: array<f32>;
//#region tiled
var<workgroup> A: array<f32, 256>;      // a tile of a, 16 x 16
var<workgroup> B: array<f32, 256>;      // a tile of b

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3u,
        @builtin(local_invocation_id) me: vec3u,
        @builtin(workgroup_id) g: vec3u) {
  let r = me.y; let c = me.x;           // my place in the tile
  var sum = 0.0;
  for (var k0 = 0u; k0 < K; k0 += 16) {
    let ai = g.y * 16 + r; let ak = k0 + c;
    let bk = k0 + r;       let bj = g.x * 16 + c;
    A[r * 16 + c] = select(0.0, a[ai * K + ak], ai < M && ak < K);
    B[r * 16 + c] = select(0.0, b[bk * N + bj], bk < K && bj < N);
    workgroupBarrier();                 // both tiles are there
    for (var k = 0u; k < 16; k++) {
      sum += A[r * 16 + k] * B[k * 16 + c];
    }
    workgroupBarrier();                 // nobody needs them any more
  }
  if (id.y < M && id.x < N) { y[id.y * N + id.x] = sum; }
}
//#endregion
`;
const clean = (s) => s.replace(/^\/\/#.*\n/gm, '').trim() + '\n', up = (n, d) => Math.ceil(n / d);
// each kernel as { code, groups, reads, size of the result }
const relu = (n) => ({ code: sizes({ SIZE: n }) + clean(RELU), groups: [up(n, 64)], out: n });
const transpose = (M, N, WX = 8, WY = 8) => ({ code: sizes({ M, N, WX, WY }) + clean(TRANSPOSE), groups: [up(N, WX), up(M, WY)], out: M * N });
const sum = (n) => ({ code: sizes({ SIZE: n }) + clean(SUM), groups: [up(n, 256)], out: up(n, 256) });
const matmul = (M, K, N) => ({ code: sizes({ M, K, N }) + clean(MATMUL), groups: [up(N, 16), up(M, 4)], out: M * N });
const tiled = (M, K, N) => ({ code: sizes({ M, K, N }) + clean(TILED), groups: [up(N, 16), up(M, 16)], out: M * N });
module.exports = { tiled, relu, transpose, sum, matmul, sizes };
