# A compute shader compiler for Xe-LP

Compile one unsigned word per invocation. The same scalar expression becomes **Vulkan SPIR-V**, **WebGPU WGSL** or **Intel Gen12.0 SIMD8 instructions**. The compiler lives in this workspace and uses the checkout's [toolkit](../../packages/toolkit/README.md). It has no dependency on Mesa, glslang, Dawn or Intel IGA. Those projects provide independent checks.

**Status** — Experimental. The example ran through Vulkan and WebGPU on a CPU Vulkan implementation. Intel IGA disassembled and reassembled the native output. The Xe-LP program and packet fragments have not run on hardware. No OS driver is installed or replaced.

[What Mesa does and why](docs/mesa.md) · [Index of pass calls](docs/passes.md) · [OS integration](docs/dispatch.md) · [Chromium and Dawn](docs/chromium.md) · [Tests](test/compute.test.ts)

## Run it

From the repository root with Node 22.18 or newer, install the workspaces once. Give the example an output directory and an optional input path, both relative to `apps/shader`.

```sh
npm ci
npm run -s example -w apps/shader -- dist/demo examples/map.comp
npm run -s example -w apps/shader -- dist/imported dist/demo/map.spv
npm run -s example -w apps/shader -- dist/web dist/demo/map.wgsl
```

All three should print **2779096482** for `i = 1` and `x = 2`. The source is [map.comp](examples/map.comp). The generated program computes `dst[i] = ((src[i] * 3u + i) ^ 0xa5a5a5a5u)`. Multiplication and addition wrap modulo 2³². With no input path the CLI builds a version containing redundant arithmetic to show constant folding.

| Output | Consumer |
| --- | --- |
| `map.spv` | Vulkan 1.1 shader module, SPIR-V 1.3 |
| `map.wgsl` | WebGPU shader module |
| `map.xelp` | Experimental Gen12.0 program, 16 bytes per instruction |
| `map.lanes.xelp`, `example.lanes.curbe`, `example.lanes.idd` | Alternative program, constant data and descriptor for loaders supplying lane IDs in r1 |
| `example.idd`, `example.load`, `example.walker` | Separate example state and command fragments at zero relative offsets, 256 words. Read [the launch contract](docs/dispatch.md) before using any binary. |

## Write one, extend the optimizer and inspect the result

Save as a module at the repository root, then run with `node --conditions=ctk-source`.

```js
import { tk } from '@go-go-golems/compiler-toolkit';
import { kernel, compiler, optimize, dispatch } from '@go-go-golems/ctk-shader';

const m = kernel((b, i, x) => b.add(b.mul(x, b.const(8)), i));
const audited = optimize.derive('audited').use(tk.std.verifySSA);
const c = compiler(m, audited);

console.log(c.stages().map(s => s.name), c.runs('selected')); // no compilation
console.log(c.get('optimized').run('main', [2, 5]));          // 42
console.log(c.get('wgsl'));                                  // Intel stages still idle
console.log(c.get('allocated').peak);                        // temporary GRFs
console.log(c.get('xelp').length, dispatch(256, 0, 0).groups);
```

The body callback builds SSA immediately. The compiler snapshots the module and evaluates requested stages lazily. Treat returned modules and maps as read-only. Start a new graph to compare another policy. `get('selected')` returns a second executable toolkit IR. Follow a selected value's `trace()` back to the scalar op and input position. [Selection](src/select.ts) and [encoding](src/xelp.ts) are separate so you can inspect live values before any bits are packed.

## Accepted profile

- One compute entry point, named `main` by default, local size 8 × 1 × 1, one-dimensional dispatch. Allocate two **distinct** buffers of at least four bytes per invocation. Set/group 0 uses binding 0 for input, 1 for output. Both are contiguous arrays of unsigned 32-bit words. The only index is the global X coordinate.
- Use the exact declaration and indexing templates from the example or the emitted WGSL. Vary the expression and add sequential `uint` or `let` definitions. The parser supports parentheses, unsigned literals with a `u` suffix, `+ * & | ^ << >>` and constant shifts 0 through 31. Use parentheses around mixed expressions. See [source.ts](src/source.ts). It is a template subset for trusted programs. It does not implement either language's full syntax, validation or diagnostics.
- Validate external modules first with `spirv-val --target-env vulkan1.1`. [read.ts](src/read.ts) imports a narrow little-endian SPIR-V 1.3 profile including glslang's local temporaries. For a renamed SPIR-V entry and remapped storage use `readSpirv(bytes, { entryPoint: 'tint_cs_0', input: [2, 7], output: [2, 4] })`. Pairs are [set, binding]. The host must install the two effective resource ranges in input/output order at BTIs 0 and 1. The reader checks the resource shape and rejects unrepresentable memory operations. It assumes a valid module. It is unsuitable as a security boundary.
- The fixed map wrapper always binds and reads the input, even when the expression ignores it. There is no partial last workgroup, data-dependent control flow, floating point, atomics, textures, shared memory or graphics stage. The native allocator reports pressure overflow. It cannot spill.

## Verify with independent tools

Run `npm run check -w apps/shader` for the type check. A focused behavioral check from this directory is `node --conditions=ctk-source --test --test-name-pattern='Xe-LP arithmetic' test/compute.test.ts`. The [test decoder](test/decode.ts) interprets the emitted fields without importing the encoder. It cannot model timing or caches.

Run `sh examples/verify.sh` from this directory with a C compiler, Vulkan SDK and Vulkan 1.1 device, glslangValidator, spirv-val and iga64 on PATH. The [Vulkan host](examples/vulkan.c) uses the first device, a compute queue and host-visible coherent storage memory. It compares all 256 outputs with unsigned C arithmetic and checks the input was preserved. This example is specific to the shipped expression.

For WebGPU, serve this directory on localhost. In the browser console, run the following after building `dist/demo`.

```js
const { probe } = await import('./examples/probe.mjs');
console.log(await probe(navigator.gpu)); // 4 words, no user shader
const { verify } = await import('./examples/webgpu.mjs');
const code = await (await fetch('./dist/demo/map.wgsl')).text();
console.log(await verify(navigator.gpu, code)); // 256
```

For another expression use the same module's `run(gpu, code, uint32Array)`. The Vulkan and WebGPU examples exercise existing implementations of those APIs. The [native path](docs/dispatch.md) bypasses both.
