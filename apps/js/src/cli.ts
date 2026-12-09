// cli.ts — `npm run js -- <command> <program.js | program.listing> [function]`: look at each stage of a program.
//
//   bytecode <program.js> [function]   the program's functions as imported from node's listing (all, or one)
//   ir       <program.js> [function]   ign of every translated function, or of one
//   run      <program.js>              interpret the program with the host's values; --check compares with node;
//                                      --compiled runs integer functions as compiled code; --stats counts the calls
//   tjs      <program.js> [function]   the integer functions in tjs, after check elimination (--raw: before it);
//                                      --stats: the checks of each function before and after
//   mid      <program.js> [function]   the integer functions lowered to mid; -O runs mid's optimizer first;
//                                      --raw lowers tjs without check elimination
//   wasm     <program.js> -o out.wasm  the integer functions as a WebAssembly module
//   trace    <program.js> <function> <mid op>   where the first value of that kind in the function's mid came from
//   asm      <program.js> <function>   the function's assembler text for this machine (x86-64 or AArch64)
//   call     <program.js> <function> [integers…]   call one function on every engine: the ign interpreter, mid's
//                                      interpreter, WebAssembly on node's engine, and native code (--no-native skips it)
//   rtq check|mid [FILE.rtq…]           the runtime language: check its sources, print a builtin's mid (src/rtq/cli.ts)

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { compileMid } from '@go-go-golems/ctk-backend';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { hostTarget } from '@go-go-golems/ctk-wasm/native';
import { capture } from './capture.ts';
import { printInstr, jumpTarget } from './decode.ts';
import { checkElimination } from './checks.ts';
import { lowerIntegers } from './lower.ts';
import { speculate } from './speculate.ts';
import { ARITH, checksOf } from './tjs.ts';
import { nativeModule } from './native.ts';
import { importProgram } from './program.ts';
import { HostRuntime } from './runtime.ts';
import { compileIntegers } from './tier.ts';
import { rtqMain } from './rtq/cli.ts';
import { translate } from './translate.ts';

if (process.argv[2] === 'rtq') process.exit(rtqMain(process.argv.slice(3)));

const [cmd, file, ...rest] = process.argv.slice(2);
const flag = (name: string): boolean => rest.includes(name);
const value = (name: string): string | undefined => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
const positional = rest.filter((a, i) => (!a.startsWith('-') || /^-\d+$/.test(a)) && rest[i - 1] !== '-o');
if (!cmd || !file) {
  console.error('usage: js bytecode|ir|run|tjs|mid|asm|call|trace|wasm <program.js> …, or js rtq check|mid …  (see src/cli.ts)');
  process.exit(2);
}

// a .listing file (what `npm run corpus` keeps beside a corpus program) is read as it is, on any node; a program is
// captured first, which needs the node the bytecode table is for
const listed = file.endsWith('.listing');
const cap = listed ? { listing: readFileSync(file, 'utf8'), stdout: existsSync(file.replace(/\.listing$/, '.stdout')) ? readFileSync(file.replace(/\.listing$/, '.stdout'), 'utf8') : '' } : capture(file);
// the program's text, for the constants the listing does not give exactly (source.ts): the program itself, or the one
// beside its listing
const sourceFile = listed ? file.replace(/\.listing$/, '.js') : file;
const program = importProgram(cap.listing, existsSync(sourceFile) ? readFileSync(sourceFile, 'utf8') : undefined);

if (cmd === 'bytecode') {
  for (const f of program.functions.values()) {
    if (positional[0] && f.id !== positional[0]) continue;
    console.log(`${f.id}: ${f.parameterCount} parameters (the receiver included), ${f.registerCount} registers, ${f.instrs.length} instructions`);
    for (const i of f.instrs) {
      const t = jumpTarget(i);
      console.log(`  ${String(i.offset).padStart(4)}  ${printInstr(i)}${t === null ? '' : `  -> ${t}`}`);
    }
    f.constants.forEach((c, k) => console.log(`  constant ${k}: ${c.kind === 'inexact' ? `${c.text} (not exact: ${c.what})` : JSON.stringify(c)}`));
  }
} else {
  const { module, skipped } = translate(program);
  for (const s of skipped) console.error(`not translated: ${s.error.message}`);
  module.apply(tk.std.verifySSA);
  if (cmd === 'ir') {
    for (const f of module.fns) if (!positional[0] || f.name === positional[0]) f.print();
  } else if (cmd === 'run') {
    const out: string[] = [];
    const write = process.stdout.write.bind(process.stdout);
    if (flag('--check')) process.stdout.write = (chunk: unknown) => (out.push(String(chunk)), true);
    const rt = new HostRuntime(module);
    if (flag('--compiled')) rt.compiled = compileIntegers(module);
    try {
      rt.runMain(text => process.stdout.write(text));
    } finally {
      process.stdout.write = write;
    }
    if (flag('--stats')) {
      const interpreted = [...rt.calls].map(([f, n]) => `${f} ${n}`).join(', ');
      const by = [...rt.bailoutsOf].map(([f, n]) => `${f} ${n}${n >= rt.maxBailouts ? ', given up' : ''}`).join('; ');
      console.error(`interpreted calls: ${interpreted || 'none'}; compiled calls: ${rt.compiledCalls}; bailouts: ${rt.bailouts}${by ? ` (${by})` : ''}`);
    }
    if (flag('--check')) {
      const same = out.join('') === cap.stdout;
      write(out.join(''));
      console.error(same ? 'same output as node' : `DIFFERENT from node, which printed:\n${cap.stdout}`);
      process.exit(same ? 0 : 1);
    }
  } else {
    if (cmd === 'tjs') {
      const { tjs, rejected } = speculate(module);
      for (const [n, why] of rejected) console.error(`not an integer function: ${n}: ${why}`);
      const counts = new Map(tjs.fns.map(f => [f.name, f.values().reduce((n, v) => n + (v.kind in ARITH ? checksOf(v).length : 0), 0)]));
      if (!flag('--raw')) tjs.apply(checkElimination);
      for (const f of tjs.fns) {
        if (positional[0] && f.name !== positional[0]) continue;
        if (flag('--stats')) console.log(`${f.name}: ${counts.get(f.name)} checks, ${f.values().reduce((n, v) => n + (v.kind in ARITH ? checksOf(v).length : 0), 0)} after check elimination`);
        else f.print();
      }
      process.exit(0);
    }
    const low = lowerIntegers(module, { eliminate: !flag('--raw') });
    for (const [n, why] of low.rejected) console.error(`not an integer function: ${n}: ${why}`);
    if (flag('-O')) optimizeMid(low.ir);
    if (cmd === 'mid') {
      for (const f of low.ir.fns) if (!positional[0] || f.name === positional[0]) f.print();
    } else if (cmd === 'trace') {
      const v = (low.ir.fn(positional[0]).values() as { kind: string; trace(): { print(): void } }[]).find(x => x.kind === positional[1]);
      if (!v) throw new Error(`${positional[0]} has no ${positional[1]}`);
      v.trace().print();
    } else if (cmd === 'asm') {
      const i = low.names.indexOf(positional[0]);
      if (i < 0) throw new Error(`${positional[0]} is not a compiled function`);
      const lines = compileMid(low.shell, low.ir, { target: hostTarget() }).asm.split('\n');
      const from = lines.findIndex(l => l.startsWith(`__ctkw_f${i}:`));
      console.log(lines.slice(from, lines.findIndex((l, k) => k > from && l.includes(`.size __ctkw_f${i},`))).join('\n'));
    } else if (cmd === 'call') {
      const [name, ...texts] = positional;
      const args = texts.map(Number);
      const row = (engine: string, f: () => unknown): void => {
        let r: string;
        try {
          r = String(f());
        } catch (e) {
          r = `trap: ${(e as Error).message}`;
        }
        console.log(`${engine.padEnd(22)}${r}`);
      };
      // the ign interpreter: the program's top-level code runs once, silently, to make the function's closure
      const rt = new HostRuntime(module, Object.create(globalThis, { console: { value: { log() {} } } }));
      const closures = new Map<string, unknown>();
      const make = rt.newClosure.bind(rt);
      rt.newClosure = (fn, context) => {
        const c = make(fn, context);
        closures.set(fn, c);
        return c;
      };
      rt.main();
      row('ign interpreter', () => (closures.get(name) as (...a: number[]) => unknown)(...args));
      if (!low.names.includes(name)) console.log(`not compiled: ${low.rejected.get(name) ?? 'no such function'}`);
      else {
        const ctx: { call(f: number, a: unknown[]): unknown[] } = { call: (f, a) => low.ir.run(low.names[f], a, ctx) as unknown[] };
        row('mid interpreter', () => (low.ir.run(name, args, ctx) as unknown[])[0]);
        const bytes = encode(emitModule(low.shell, low.ir.clone()).module);
        const wasm = (await (globalThis as unknown as { WebAssembly: { instantiate(b: Uint8Array): Promise<{ instance: { exports: Record<string, (...a: number[]) => number> } }> } }).WebAssembly.instantiate(bytes)).instance.exports;
        row("Wasm on node's engine", () => wasm[name](...args));
        if (!flag('--no-native')) row(`native ${process.arch}`, () => nativeModule(low).call(name, args));
      }
    } else if (cmd === 'wasm') {
      const bytes = encode(emitModule(low.shell, low.ir).module);
      writeFileSync(value('-o') ?? 'out.wasm', bytes);
      console.error(`${bytes.length} bytes: ${low.names.join(', ')}`);
    } else throw new Error(`unknown command ${cmd}`);
  }
}
