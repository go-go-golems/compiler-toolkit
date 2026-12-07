// instrument/read.ts — reading what instrument/profile.ts counted: the layout the pass returns (where each counter is,
// what it counts, each block's source lines) and readProfile, which turns the counters' bytes into a profile. No
// dependency on the IR, so a host imports it alone (`@go-go-golems/ctk-mid/profile`: the workbench's page, which has
// no compiler in it).

export type ProfileMode = 'calls' | 'blocks' | 'time';

/** a block's counter and where it came from */
export interface ProfileBlock {
  /** the function's index in `functions` */
  fn: number;
  name: string;
  /** its counter's byte offset in the region */
  at: number;
  /** the values in it (instructions, roughly): count × values is the work done in it */
  values: number;
  /** its source lines, `file:line`, each with the number of its values from that line */
  lines: [string, number][];
}

/** what the pass did, and how to read the counters: kept with the program, read with readProfile */
export interface ProfileLayout {
  format: 'ctk-profile-layout/1';
  mode: ProfileMode;
  /** the region's address in memory 0, and its size in bytes */
  base: number;
  bytes: number;
  /** each function: its name, its counters' byte offsets in the region (inclusive and self time when timed), its
   *  first source position */
  functions: { name: string; calls: number; incl?: number; self?: number; blocks: number[]; loc?: string }[];
  blocks: ProfileBlock[];
  /** the clock import's function index (time) */
  clock?: { module: string; name: string; index: number };
}

/** a profile: what readProfile makes of the counters (JSON: the file `ctk-c -fprofile` writes) */
export interface Profile {
  format: 'ctk-profile/1';
  mode: ProfileMode;
  /** every function that was called, the most called (or, timed, the most self time) first */
  functions: { name: string; calls: number; inclNs?: number; selfNs?: number; loc?: string }[];
  /** every block that ran, by count × values (the work) */
  blocks: { fn: string; block: string; count: number; values: number; lines: string[] }[];
  /** source lines: executions (the largest count of a block with code from it) and work (Σ count × its values) */
  lines: { file: string; line: number; count: number; work: number }[];
}

/** the profile in `region` (the bytes at layout.base, layout.bytes of them) */
export function readProfile(layout: ProfileLayout, region: Uint8Array): Profile {
  const dv = new DataView(region.buffer, region.byteOffset, region.byteLength);
  const u64 = (off: number) => Number(dv.getBigUint64(off, true));
  const i64 = (off: number) => Number(dv.getBigInt64(off, true));
  const timed = layout.mode === 'time';
  const functions = layout.functions
    .map(f => ({ name: f.name, calls: u64(f.calls), ...(timed ? { inclNs: i64(f.incl!), selfNs: i64(f.self!) } : {}), ...(f.loc ? { loc: f.loc } : {}) }))
    .filter(f => f.calls > 0)
    .sort((a, b) => (timed ? b.selfNs! - a.selfNs! : 0) || b.calls - a.calls);
  const blocks: Profile['blocks'] = [];
  const lines = new Map<string, { count: number; work: number }>();
  for (const b of layout.blocks) {
    const count = u64(b.at);
    if (!count) continue;
    blocks.push({ fn: layout.functions[b.fn]!.name, block: b.name, count, values: b.values, lines: b.lines.map(l => l[0]) });
    for (const [l, n] of b.lines) {
      const e = lines.get(l) ?? { count: 0, work: 0 };
      e.count = Math.max(e.count, count);
      e.work += count * n;
      lines.set(l, e);
    }
  }
  blocks.sort((a, b) => b.count * b.values - a.count * a.values);
  return {
    format: 'ctk-profile/1',
    mode: layout.mode,
    functions,
    blocks,
    lines: [...lines]
      .map(([l, e]) => {
        const k = l.lastIndexOf(':');
        return { file: l.slice(0, k), line: Number(l.slice(k + 1)), ...e };
      })
      .sort((a, b) => b.work - a.work),
  };
}

/** a profile as text: the hot functions, blocks and lines (the CLI prints it) */
export function profileText(p: Profile, top = 20): string {
  const out: string[] = [];
  const timed = p.mode === 'time';
  const ms = (ns: number) => (ns / 1e6).toFixed(3);
  out.push(`ctk profile (${p.mode}): ${p.functions.length} functions called`);
  out.push(timed ? '      calls     self ms     incl ms  function' : '      calls  function');
  for (const f of p.functions.slice(0, top))
    out.push(timed ? `${String(f.calls).padStart(11)} ${ms(f.selfNs!).padStart(11)} ${ms(f.inclNs!).padStart(11)}  ${f.name}` : `${String(f.calls).padStart(11)}  ${f.name}`);
  if (p.blocks.length) {
    out.push('', '      count  values  block');
    for (const b of p.blocks.slice(0, top)) out.push(`${String(b.count).padStart(11)} ${String(b.values).padStart(7)}  ${b.fn}:${b.block}  ${b.lines.slice(0, 3).join(' ')}`);
    out.push('', '      count        work  line');
    for (const l of p.lines.slice(0, top)) out.push(`${String(l.count).padStart(11)} ${String(l.work).padStart(11)}  ${l.file}:${l.line}`);
  }
  return out.join('\n') + '\n';
}
