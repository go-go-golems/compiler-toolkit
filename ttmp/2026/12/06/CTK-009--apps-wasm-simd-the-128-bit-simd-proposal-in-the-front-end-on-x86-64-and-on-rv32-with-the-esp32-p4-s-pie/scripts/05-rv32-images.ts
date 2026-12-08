// 05-rv32-images.ts — CTK-009 S3: the benchmark modules for the RV32 checks, and a fingerprint of their RV32 images.
//
//   node --conditions=ctk-source --stack-size=4000 05-rv32-images.ts build OUT_DIR
//     compiles the 13 benchmarks (apps/wasm/bench/src/NAME.c) at their P4 sizes (bench/p4.ts `defines`, as script 81's
//     modules are) with the bench's own clang and wasm32 flags (bench/build.ts) twice: OUT_DIR/scalar/NAME.wasm as the
//     bench builds them, and OUT_DIR/simd/NAME.wasm with -msimd128 added (clang then vectorizes into Wasm SIMD)
//   node --conditions=ctk-source --stack-size=4000 05-rv32-images.ts images WASM_DIR [--tree ROOT]
//     compiles every NAME.wasm of WASM_DIR with compileRv32Image of the compiler-toolkit tree ROOT (default: the
//     current directory) and prints one line per module: name, image bytes, sha256 of the image. Running it with two
//     trees and diffing the outputs shows whether the images are byte-identical.
//
// Run from a compiler-toolkit worktree's root (the bench sources and flags are taken from it). Writes nothing into the
// repository.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const cwd = process.cwd();

if (argv[0] === 'build') {
  const out = resolve(argv[1] ?? '');
  const { findTools, wasmCflags, wasmLdflags, warnings } = await import(pathToFileURL(join(cwd, 'apps/wasm/bench/build.ts')).href);
  const { p4Benchmarks, p4Defines } = await import(pathToFileURL(join(cwd, 'apps/wasm/bench/p4.ts')).href);
  const tools = findTools();
  for (const kind of ['scalar', 'simd']) {
    mkdirSync(join(out, kind, 'obj'), { recursive: true });
    for (const b of p4Benchmarks) {
      const src = join(cwd, 'apps/wasm/bench/src', `${b.name}.c`);
      const obj = join(out, kind, 'obj', `${b.name}.o`);
      const wasm = join(out, kind, `${b.name}.wasm`);
      const flags = [...wasmCflags, ...(kind === 'simd' ? ['-msimd128'] : []), ...warnings, ...p4Defines(b)];
      execFileSync(tools.clang, [...flags, '-c', src, '-o', obj]);
      execFileSync(tools.rustLld, [...wasmLdflags, '-o', wasm, obj]);
      console.log(`${kind}/${b.name}.wasm: ${readFileSync(wasm).length} bytes (clang ${flags.join(' ')})`);
    }
  }
} else if (argv[0] === 'images') {
  const dir = resolve(argv[1] ?? '');
  const tree = resolve(opt('--tree', cwd));
  const { compileRv32Image } = await import(pathToFileURL(join(tree, 'apps/wasm/src/backend/rv32/compile.ts')).href);
  for (const f of readdirSync(dir).filter(x => x.endsWith('.wasm')).sort()) {
    const out = compileRv32Image(new Uint8Array(readFileSync(join(dir, f))));
    const sha = createHash('sha256').update(out.image).digest('hex');
    console.log(`${f.slice(0, -5).padEnd(14)} ${String(out.image.length).padStart(7)} ${sha}`);
  }
} else {
  console.error('usage: 05-rv32-images.ts build OUT_DIR | images WASM_DIR [--tree ROOT]');
  process.exitCode = 2;
}
