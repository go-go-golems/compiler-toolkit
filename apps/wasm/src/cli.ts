// cli.ts — `npm run wasm -- <command> …`: look at a module and run it on the IR interpreter.
//
//   decode   <file.wasm>                   the sections: types, imports, functions, tables, memories, tags, globals, exports
//   validate <file.wasm> [--v1]            decode and validate with the default feature set or Wasm 1.0 (--v1)
//   ir       <file.wasm> [function]        mid of every function, or of one (index, export or IR name)
//   run      <file.wasm> <export> [args…]  call an export on the interpreter; arguments are read by the parameter
//                                          types (i64 as integers, f32/f64 as decimals, a v128 as shape:lanes,
//                                          i32x4:1,2,3,-4); results printed by type
//   asm      <file.wasm> [-o out.s] [--checked] [--c-exports] [--init name]
//                                          x86-64 assembler text (stdout without -o); --stats per function
//
// Imports from the module "spectest" are the spec tests' host module; any other import is an error.

import { readFileSync } from 'node:fs';
import { decode } from './binary.ts';
import { validate } from './validate.ts';
import { WASM1, WASM3, tagTypeIndices, funcTypeText, funcTypes, f32bits, f64bits, formatF32, formatF64, formatV128, fromLanes, isShape } from '@go-go-golems/ctk-mid';
import type { ValType, WasmModule, V128 } from '@go-go-golems/ctk-mid';
import { compile, compileWasm } from './compile.ts';
import { instantiate } from '@go-go-golems/ctk-run';
import { spectest } from './spec/runner.ts';
import { writeFileSync } from 'node:fs';

function usage(): never {
  console.error(`usage: wasm decode|validate|ir|run <file.wasm> …  (see src/cli.ts)`);
  process.exit(2);
}

const argv = process.argv.slice(2);
const features = argv.includes('--v1') ? WASM1 : WASM3;
const flag = (f: string) => argv.includes(f);
const option = (f: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : undefined);
const [cmd, file, ...rest] = argv.filter((a, i) => !a.startsWith('-') && !['-o', '--init'].includes(argv[i - 1]));
if (!cmd || !file) usage();
const bytes = new Uint8Array(readFileSync(file));

function summary(m: WasmModule): string {
  const out: string[] = [];
  const fts = funcTypes(m);
  out.push(`types (${m.types.length})`);
  m.types.forEach((t, i) => out.push(`  ${i}: ${funcTypeText(t)}`));
  if (m.imports.length) out.push(`imports (${m.imports.length})`);
  for (const im of m.imports) out.push(`  ${im.module}.${im.name}: ${im.desc.kind}${im.desc.kind === 'func' || im.desc.kind === 'tag' ? ` ${funcTypeText(m.types[im.desc.type])}` : ''}`);
  const nImp = fts.length - m.funcs.length;
  out.push(`functions (${m.funcs.length} defined, ${nImp} imported)`);
  m.codes.forEach((c, i) => {
    const name = m.names.get(nImp + i);
    out.push(`  ${nImp + i}${name ? ` ${name}` : ''}: ${funcTypeText(fts[nImp + i])}, ${c.locals.length} locals, ${c.body.length} instructions`);
  });
  for (const t of m.tables) out.push(`table ${t.elem} ${t.limits.min}..${t.limits.max ?? ''}`);
  for (const mem of m.mems) out.push(`memory ${mem.limits.min}..${mem.limits.max ?? ''} pages`);
  const tags = tagTypeIndices(m);
  const importedTags = tags.length - m.tags.length;
  m.tags.forEach((t, i) => out.push(`tag ${importedTags + i}: ${funcTypeText(m.types[t])}`));
  m.globals.forEach((g, i) => out.push(`global ${i}: ${g.type.mutable ? 'mut ' : ''}${g.type.type}`));
  for (const e of m.exports) out.push(`export "${e.name}": ${e.kind} ${e.index}`);
  if (m.start !== null) out.push(`start: ${m.start}`);
  if (m.elems.length) out.push(`element segments: ${m.elems.length}`);
  if (m.datas.length) out.push(`data segments: ${m.datas.length} (${m.datas.reduce((n, d) => n + d.bytes.length, 0)} bytes)`);
  for (const c of m.customs) out.push(`custom section "${c.name}" (${c.bytes.length} bytes)`);
  return out.join('\n');
}

function parseArg(s: string, t: ValType): unknown {
  switch (t) {
    case 'exnref':
      if (s === 'null') return null;
      break;
    case 'i32':
      return Number(s) | 0;
    case 'i64':
      return BigInt.asIntN(64, BigInt(s));
    case 'f32':
      return f32bits(Math.fround(Number(s)));
    case 'f64':
      return f64bits(Number(s));
    case 'v128': {
      // shape:lanes, every lane given: i32x4:1,2,3,-4 or f32x4:1.5,0,0,-1 (floats as numbers)
      const m = s.match(/^(\w+):(.*)$/);
      if (!m || !isShape(m[1])) throw new Error(`a v128 argument is shape:lanes, as i32x4:1,2,3,4 (got ${s})`);
      const shape = m[1];
      const lane = (x: string) =>
        shape === 'f32x4' ? f32bits(Math.fround(Number(x))) : shape === 'f64x2' ? f64bits(Number(x)) : shape === 'i64x2' ? BigInt(x) : Number(x);
      return fromLanes(shape, m[2].split(',').map(lane));
    }
  }
  throw new Error(`cannot pass a ${t} from the command line`);
}
function showResult(x: unknown, t: ValType): string {
  switch (t) {
    case 'i32':
      return `${x} (i32)`;
    case 'i64':
      return `${x} (i64)`;
    case 'f32':
      return `${formatF32(x as number)} (f32)`;
    case 'f64':
      return `${formatF64(x as bigint)} (f64)`;
    case 'v128':
      return `${formatV128(x as V128)} (v128)`;
  }
  return `${x === null ? 'null' : 'ref'} (${t})`;
}

try {
  switch (cmd) {
    case 'decode':
      console.log(summary(decode(bytes, { features })));
      break;
    case 'validate': {
      const m = decode(bytes, { features });
      validate(m, features);
      console.log(`valid: ${m.codes.length} functions`);
      break;
    }
    case 'ir': {
      const c = compile(bytes, features);
      const which = rest[0];
      if (!which) c.ir.print();
      else {
        // a function index, an exported function's name, or the function's name in the IR
        const names: string[] = c.ir.meta.fnNames;
        const exp = c.module.exports.find(e => e.kind === 'func' && e.name === which);
        const name = /^\d+$/.test(which) ? names[Number(which)] : exp ? names[exp.index] : which;
        c.ir.fn(name).print();
      }
      break;
    }
    case 'run': {
      const c = compile(bytes, features);
      const host = spectest();
      const inst = instantiate(c, (mod, name) => (mod === 'spectest' ? host.get(name) : undefined));
      const [name, ...args] = rest;
      const e = inst.export(name);
      if (!e || e.kind !== 'func') throw new Error(`no exported function "${name}"`);
      const t = e.value.type;
      if (args.length !== t.params.length) throw new Error(`${name} takes ${t.params.length} arguments: ${funcTypeText(t)}`);
      const t0 = performance.now();
      const results = inst.invoke(name, args.map((a, i) => parseArg(a, t.params[i])));
      const ms = (performance.now() - t0).toFixed(1);
      results.forEach((r, i) => console.log(showResult(r, t.results[i])));
      console.error(`(${ms} ms on the IR interpreter)`);
      break;
    }
    case 'asm': {
      const c = compileWasm(bytes, { features, checked: flag('--checked'), cExports: flag('--c-exports'), initSymbol: option('--init') });
      const out = option('-o');
      if (out) writeFileSync(out, c.asm);
      else console.log(c.asm);
      if (flag('--stats'))
        for (const s of c.stats)
          console.error(`${s.name}: ${s.values} values, ${s.alloc.rounds} rounds, ${s.alloc.spilled} spilled, ${s.alloc.slots} slots, ${s.alloc.coalesced}/${s.alloc.moves} moves coalesced`);
      break;
    }
    default:
      usage();
  }
} catch (e) {
  console.error(`${(e as Error).name}: ${(e as Error).message}`);
  process.exitCode = 1;
}
