// A native stage groups executed direct calls by their originating bytecode function.
// Keep every machine copy separate, including cold copies and inlined callers.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { compileToSo } from '@go-go-golems/ctk-wasm/native';
import { buildWasiHost } from '@go-go-golems/ctk-wasm/run/native';
import type { StageOp } from './stages.ts';
import type { WholeProgram } from './whole/program.ts';

interface Cost {
  calls: number;
  inclusiveIr: number;
}

// Only the uncompressed, instruction-only format requested below. The address on
// calls= is the target. The following row charges its descendants to the caller.
export function callCosts(profile: string, so: string): Map<number, Cost> {
  const costs = new Map<number, Cost>();
  const lines = profile.split('\n');
  if (!lines.includes('positions: instr') || !lines.includes('events: Ir')) throw new Error('expected Callgrind instruction positions and Ir');
  let ours = false, found = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('ob=')) {
      ours = line.slice(3) === so;
      if (ours) found = true;
    }
    if (!ours || !line.startsWith('calls=')) continue;
    const edge = /^calls=(\d+) /.exec(line);
    const row = /^(0x[\da-f]+) (\d+)\s*$/.exec(lines[++i]);
    if (!edge || !row) throw new Error('invalid Callgrind edge at line ' + i);
    const pc = Number(row[1]);
    const cost = costs.get(pc) ?? { calls: 0, inclusiveIr: 0 };
    cost.calls += Number(edge[1]);
    cost.inclusiveIr += Number(row[2]);
    costs.set(pc, cost);
  }
  if (!found) throw new Error('Callgrind did not profile ' + so);
  return costs;
}

export function nativeCalls(p: WholeProgram, expected: string, siteOf: (v: AnyValue) => string | null): { calls: Map<string, StageOp[]>; bytes: number; instructions: number } {
  if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('native costs require Linux x86-64');
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'ctk-costs-'));
  try {
    const host = buildWasiHost(dir);
    const so = join(dir, 'program.so'), cg = join(dir, 'calls.cg');
    const sites = new Map<string, AnyValue>();
    compileToSo({ module: p.module, ir: p.ir.clone() }, so, dir, { x64CallSites: sites });
    const code = readFileSync(so);
    const binary = createHash('sha256').update(code).digest('hex');
    const stdout = execFileSync('valgrind', ['--tool=callgrind', '--dump-instr=yes', '--dump-line=no', '--compress-pos=no',
      '--compress-strings=no', '--callgrind-out-file=' + cg, host, so, 'program'], { encoding: 'utf8' });
    if (stdout !== expected) throw new Error('native output differs from Node');
    const profile = readFileSync(cg, 'utf8');
    const costs = callCosts(profile, so);
    const summary = /^summary: (\d+)$/m.exec(profile);
    if (!summary) throw new Error('missing Callgrind instruction total');
    const symbols = execFileSync('nm', ['--defined-only', so], { encoding: 'utf8', maxBuffer: 16 << 20 });
    const addresses = new Map<string, number>();
    for (const m of symbols.matchAll(/^([\da-f]+) t (__ctkw_pc\d+)$/gm)) addresses.set(m[2], parseInt(m[1], 16));
    const groups = new Map<string, StageOp[]>();
    for (const [label, v] of sites) {
      const site = siteOf(v);
      if (!site) continue;
      const address = addresses.get(label);
      if (address === undefined) throw new Error('missing native label ' + label);
      const pc = '0x' + address.toString(16);
      const { calls, inclusiveIr } = costs.get(address) ?? { calls: 0, inclusiveIr: 0 };
      const caller = p.names[v.fn.meta.index as number];
      const target = p.names[Number(v.attrs.sym.slice('__ctkw_f'.length))];
      const fn = site.slice(0, site.lastIndexOf('@'));
      const ops = groups.get(fn) ?? [];
      ops.push({ id: ops.length, ref: pc, op: 'call', block: v.block!.name, args: [], site,
        attrs: { pc, binary, caller, target, calls, inclusiveIr },
        label: `${pc} ${caller} call ${target} (${calls} calls, ${inclusiveIr} inclusive Ir)` });
      groups.set(fn, ops);
    }
    return { calls: groups, bytes: code.length, instructions: Number(summary[1]) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
