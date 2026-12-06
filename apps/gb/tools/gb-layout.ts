#!/usr/bin/env node
// gb-layout.mjs — the gb_t layout compiled code bakes in (runtime/gb_abi.h GB_ABI_FIELDS), for a target, as the
// compiler's `L`: { a: 0, b: 1, ..., ent_fn: 8 }, in the list's order.
//
//   node tools/gb-layout.mjs [rv32|host] [--write] [--cc PATH]
//     rv32 (default): the list compiled to assembler by riscv32-esp-elf-gcc (ESP-IDF's, with the firmware's flags) and
//                     read from its .word lines; --write stores it in compiler/gb-layout-rv32.json
//     host:           compiled with the host cc and run (the names come from this run for both targets)
// Exit 1 when compiler/gb-layout-rv32.json differs from what the toolchain says (without --write).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { asGbLayout } from '../compiler/frontend/module.ts';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(repo, 'build', 'layout');
const JSON_PATH = join(repo, 'compiler', 'gb-layout-rv32.json');
const SRC = `/* written by tools/gb-layout.mjs */
#include <stdio.h>
#include "gb_abi.h"
#define VALUE(n, v) (unsigned)(v),
#define NAME(n, v) #n,
const unsigned gb_layout_values[] = { GB_ABI_FIELDS(VALUE) };
#ifdef LAYOUT_MAIN
static const char *const names[] = { GB_ABI_FIELDS(NAME) };
int main(void) {
  for (unsigned i = 0; i < sizeof names / sizeof names[0]; i++) printf("%s %u\\n", names[i], gb_layout_values[i]);
  return 0;
}
#endif
`;

function host(cc = 'cc'): [name: string, value: number][] {
  mkdirSync(out, { recursive: true });
  const src = join(out, 'layout.c');
  const bin = join(out, 'layout-host');
  writeFileSync(src, SRC);
  execFileSync(cc, ['-std=gnu11', '-DLAYOUT_MAIN', '-I', join(repo, 'runtime'), src, '-o', bin]);
  return execFileSync(bin, { encoding: 'utf8' }).trim().split('\n').map((l) => l.split(' ')).map(([n, v]) => [n, +v]);
}

/** a target's layout, every field's value by name (the list's order; GB_ABI_FIELDS may name more than GbLayout) */
export function layoutFor(target = 'rv32', { cc }: { cc?: string } = {}): Record<string, number> {
  const names = host().map(([n]) => n);
  if (target === 'host') return Object.fromEntries(host(cc));
  const gcc = cc || join(homedir(), '.espressif/tools/riscv32-esp-elf/esp-14.2.0_20241119/riscv32-esp-elf/bin/riscv32-esp-elf-gcc');
  const s = execFileSync(gcc, ['-std=gnu11', '-O2', '-march=rv32imafc_zicsr_zifencei', '-mabi=ilp32f', '-I', join(repo, 'runtime'), '-S', '-o', '-', join(out, 'layout.c')], { encoding: 'utf8' });
  const at = s.indexOf('gb_layout_values:');
  if (at < 0) throw new Error('gb-layout: no gb_layout_values in the RV32 assembler');
  const words = [...s.slice(at).matchAll(/^\s*\.word\s+(\d+)/gm)].map((m) => +m[1]).slice(0, names.length);
  if (words.length !== names.length) throw new Error(`gb-layout: ${words.length} values for ${names.length} names`);
  return Object.fromEntries(names.map((n, i) => [n, words[i]]));
}

export function readLayout() {
  return asGbLayout(JSON.parse(readFileSync(JSON_PATH, 'utf8')), JSON_PATH);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const target = args.find((a) => a === 'rv32' || a === 'host') || 'rv32';
  const ci = args.indexOf('--cc');
  const L = layoutFor(target, { cc: ci >= 0 ? args[ci + 1] : undefined });
  const text = JSON.stringify(L) + '\n';
  if (target === 'rv32' && args.includes('--write')) writeFileSync(JSON_PATH, text);
  else if (target === 'rv32' && existsSync(JSON_PATH) && readFileSync(JSON_PATH, 'utf8') !== text) {
    console.error(`gb-layout: ${JSON_PATH} differs from the toolchain's layout:\n${text}`);
    process.exit(1);
  }
  process.stdout.write(text);
}
