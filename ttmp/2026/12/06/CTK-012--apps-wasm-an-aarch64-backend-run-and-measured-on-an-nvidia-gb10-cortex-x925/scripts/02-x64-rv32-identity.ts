// 02-x64-rv32-identity.ts — the byte-identity gate of CTK-012: x86-64's assembler text (default and checked builds)
// and RV32's code image for the 13 benchmark modules and their SIMD modules (apps/wasm/bench/out/*.wasm, from
// bench/build.ts), hashed per build, and the full x86-64 text written to OUT_DIR for diffing. Run it on the base
// commit once (the reference, kept in the ticket's various/) and after every change to shared backend code; the two
// outputs must be identical:
//
//   node --conditions=ctk-source --stack-size=4000 ttmp/.../scripts/02-x64-rv32-identity.ts OUT_DIR   (from the root)
//   diff ttmp/.../various/identity-base.txt OUT_DIR/identity.txt
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const out = process.argv[2];
if (!out) throw new Error('usage: 02-x64-rv32-identity.ts OUT_DIR');
mkdirSync(out, { recursive: true });
const { compileWasm } = await import(pathToFileURL(resolve(root, 'apps/wasm/src/backend/compile.ts')).href);
const { compileRv32Image } = await import(pathToFileURL(resolve(root, 'apps/wasm/src/backend/rv32/compile.ts')).href);
const dir = resolve(root, 'apps/wasm/bench/out');
const files = readdirSync(dir).filter(f => f.endsWith('.wasm')).sort();
const sha = (x: string | Uint8Array) => createHash('sha256').update(x).digest('hex').slice(0, 24);
const lines: string[] = [];
for (const f of files) {
  const bytes = new Uint8Array(readFileSync(join(dir, f)));
  for (const checked of [false, true]) {
    const tag = `${f} x86-64 ${checked ? 'checked' : 'default'}`;
    try {
      const c = compileWasm(bytes, { name: 'm', checked, cExports: true, initSymbol: 'bench_init' });
      writeFileSync(join(out, `${f}.${checked ? 'checked' : 'default'}.s`), c.asm);
      lines.push(`${tag}: ${sha(c.asm)}`);
    } catch (e) {
      lines.push(`${tag}: THROWS ${(e as Error).message.split('\n')[0]}`);
    }
  }
  try {
    const r = compileRv32Image(bytes, {});
    lines.push(`${f} rv32: ${sha(r.image)}`);
  } catch (e) {
    lines.push(`${f} rv32: THROWS ${(e as Error).message.split('\n')[0]}`);
  }
}
writeFileSync(join(out, 'identity.txt'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
