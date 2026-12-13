// regexp-harness.ts — the regular-expression engine (runtime/regexp-pattern.rtq, CTK-JS-006 design-doc/01 §5.1) against node's
// own RegExp. A case is a pattern, its flags, and subjects each with the start positions to try. The cases go into a
// program's image; a test driver in rtq (DRIVER below) compiles each pattern with RegExpCompile and runs
// RegExpExecRaw from every start, printing one line per subject through WASI; the module runs on mid's interpreter,
// WebAssembly and native code (engines.ts's runWhole). node computes the same lines with its own RegExp: the flag d
// gives each capture's start and end, g or y makes exec start at lastIndex. A pattern node rejects prints node's
// message; a pattern the engine refuses (§5.1.5) prints the refusal, which the case states.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import { removeDeadFunctions } from '@go-go-golems/ctk-mid';
import { runtimeImage, RuntimeModule, TAGGING, captureNode, compileRtq, runtimeSources } from '../src/index.ts';
import { runWhole } from '../src/engines.ts';
import { keepRoots } from '../src/rtq/gc.ts';
import type { GcOptions } from '../src/rtq/gc.ts';
import type { WholeEngine } from '../src/engines.ts';
import type { WholeProgram } from '../src/whole/program.ts';
import { MAX_PAGES, ROOT_STACK_BYTES } from '../src/whole/abi.ts';

export interface Subject {
  s: string;
  /** the start positions to run from */
  starts: number[];
}
export interface Case {
  pattern: string;
  flags: string;
  subjects: Subject[];
  /** the message this engine gives instead of node's result: a refusal (§5.1.5), or V8's text where node accepts and
   * this engine refuses by design (nesting deeper than 256) */
  refused?: string;
  /** where the case comes from, for messages */
  origin?: string;
}

/** the test driver: one line per compile error ("E <message>"), else one line per subject of one token per start:
 * "x" for no match, else the captures' "start-end" (or "_" when unset) joined by commas */
const DRIVER = `
// the units of s, those outside printable ASCII (and the backslash) as \\uXXXX
macro TestHexDigit(d: int32): String {
  return StringFromCharCode(SelectHexUnit(d));
}
macro SelectHexUnit(d: int32): int32 {
  if (d < 10) {
    return 48 + d;
  }
  return 87 + d;
}
builtin TestEscape(s: String): String {
  const f: String = Flatten(s);
  let out: String = "";
  let i: int32 = 0;
  while (i < f.length) {
    const u: int32 = SeqCharAt(f, i);
    if (u >= 32 && u < 127 && u != 92) {
      out = StringAdd(out, StringFromCharCode(u));
    } else {
      out = StringAdd(out, "\\\\u");
      out = StringAdd(out, TestHexDigit((u >> 12) & 15));
      out = StringAdd(out, TestHexDigit((u >> 8) & 15));
      out = StringAdd(out, TestHexDigit((u >> 4) & 15));
      out = StringAdd(out, TestHexDigit(u & 15));
    }
    i = i + 1;
  }
  return out;
}
builtin TestDescribe(m: Object): String {
  if (m == NullConstant()) {
    return "x";
  }
  const a: FixedArray = UnsafeCast<FixedArray>(m);
  let out: String = "";
  let k: int32 = 0;
  while (k < a.length) {
    if (k > 0) {
      out = StringAdd(out, ",");
    }
    const from: int32 = SmiUntag(UnsafeCast<Smi>(a.objects[k]));
    const to: int32 = SmiUntag(UnsafeCast<Smi>(a.objects[k + 1]));
    if (from < 0 || to < 0) {
      out = StringAdd(out, "_");
    } else {
      out = Concat3(out, NumberToString(SmiTag(from)), "-");
      out = StringAdd(out, NumberToString(SmiTag(to)));
    }
    k = k + 2;
  }
  return out;
}
transitioning builtin RegExpTestDriver(cases: FixedArray): Object {
  let i: int32 = 0;
  while (i < cases.length) {
    const k: FixedArray = UnsafeCast<FixedArray>(cases.objects[i]);
    try {
      const data: RegExpData = RegExpCompile(UnsafeCast<String>(k.objects[0]), UnsafeCast<String>(k.objects[1]));
      WriteString(1, "C\\n");
      let j: int32 = 2;
      while (j < k.length) {
        const subject: String = UnsafeCast<String>(k.objects[j]);
        const starts: FixedArray = UnsafeCast<FixedArray>(k.objects[j + 1]);
        let line: String = "";
        let q: int32 = 0;
        while (q < starts.length) {
          const m: Object = RegExpExecRaw(data, subject, SmiUntag(UnsafeCast<Smi>(starts.objects[q])));
          if (q > 0) {
            line = StringAdd(line, " ");
          }
          line = StringAdd(line, TestDescribe(m));
          q = q + 1;
        }
        WriteString(1, StringAdd(line, "\\n"));
        j = j + 2;
      }
    } catch (e: Object) {
      WriteString(1, Concat3("E ", TestEscape(ToString(GetProperty(e, "message"))), "\\n"));
    }
    i = i + 1;
  }
  return UndefinedConstant();
}
`;

const escape = (s: string): string => s.replace(/[^\x20-\x5b\x5d-\x7e]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** node's lines for each case (DRIVER's format); the function's text also runs in the pinned node (oracle) */
function expectedLines(cases: Case[]): string[][] {
  const esc = (s: string): string => s.replace(/[^\x20-\x5b\x5d-\x7e]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return cases.map(c => {
    if (c.refused !== undefined) return [`E ${esc(c.refused)}`];
    let re: RegExp;
    try {
      re = new RegExp(c.pattern, c.flags);
    } catch (e) {
      return [`E ${esc((e as Error).message)}`];
    }
    const probe = new RegExp(c.pattern, c.flags.replace(/[gy]/g, '') + 'd' + (re.sticky ? 'y' : 'g'));
    return [
      'C',
      ...c.subjects.map(({ s, starts }) =>
        starts
          .map(p => {
            probe.lastIndex = p;
            const m = probe.exec(s) as (RegExpExecArray & { indices: ([number, number] | undefined)[] }) | null;
            if (!m) return 'x';
            return m.indices.map(x => (x ? `${x[0]}-${x[1]}` : '_')).join(',');
          })
          .join(' '),
      ),
    ];
  });
}

/** which node is the oracle: the pinned node 22.23.5 (captureNode) when there is one, the engine apps/js reproduces;
 * else this process's node, whose V8 may accept more (modifiers such as (?i:…) from V8 12.5 on) */
export const ORACLE: { node: string; pinned: boolean } = (() => {
  const n = captureNode();
  return n ? { node: n, pinned: true } : { node: process.execPath, pinned: false };
})();

/** node's lines for each case, computed by the oracle's node */
export function oracle(cases: Case[]): string[][] {
  if (ORACLE.node === process.execPath) return expectedLines(cases);
  const dir = mkdtempSync(join(tmpdir(), 'ctk-js-regexp-'));
  try {
    const input = join(dir, 'cases.json');
    const script = join(dir, 'oracle.cjs');
    writeFileSync(input, JSON.stringify(cases));
    // the function's source, stripped of its TypeScript annotations by node's own type stripping is not available in
    // node 22's -e; it is written in the subset that is also JavaScript once the annotations below are removed
    const js = expectedLines
      .toString()
      .replace(/\(cases: Case\[\]\): string\[\]\[\]/, '(cases)')
      .replace(/\(s: string\): string =>/, '(s) =>')
      .replace(/let re: RegExp;/, 'let re;')
      .replace(/as \(RegExpExecArray[^;]*\| null;/, ';')
      .replace(/\(e as Error\)/, 'e');
    writeFileSync(script, `const fs = require('fs');\nconst expectedLines = ${js};\nfs.writeFileSync(process.argv[3], JSON.stringify(expectedLines(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')))));\n`);
    const out = join(dir, 'out.json');
    const r = spawnSync(ORACLE.node, [script, input, out], { encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } });
    if (r.status !== 0) throw new Error(`the oracle (${ORACLE.node}) failed: ${r.stderr}`);
    return JSON.parse(readFileSync(out, 'utf8'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** the program: the runtime, the driver, and the cases in the image; _start runs the driver */
export function regexpProgram(cases: Case[], gc: GcOptions = {}): WholeProgram {
  const m = new RuntimeModule(TAGGING, { pages: 1, maxPages: MAX_PAGES, start: 0 });
  m.importFunction('wasi_snapshot_preview1', 'fd_write', ['i32', 'i32', 'i32', 'i32'], ['i32']);
  const image = runtimeImage();
  m.image = image;
  // a module that collects, as compileWhole's (CTK-JS-005): the collector's options, the image it scans, the root pass
  m.gc = { ...gc };
  image.tableIndex = n => m.tableIndex(n);
  compileRtq([...runtimeSources(), { file: 'regexp-test-driver.rtq', source: DRIVER }], m);
  const list = image.fixedArray(
    cases.map(c => image.fixedArray([image.string(c.pattern), image.string(c.flags), ...c.subjects.flatMap(s => [image.string(s.s), image.fixedArray(s.starts.map(p => image.number(p)))])])),
  );
  m.builtin('_start', [], [], rt => {
    rt.call('RegExpTestDriver', rt.taggedConst(list));
    rt.ret();
  });
  m.exported = n => n === '_start';
  const { datas, end } = image.finish();
  m.datas.push(...datas);
  const base = Math.ceil(end / 8) * 8;
  m.gc.image = { end, objects: image.objects };
  m.memory.rootStack = { base, size: ROOT_STACK_BYTES };
  m.memory.start = base + ROOT_STACK_BYTES;
  m.memory.pages = Math.ceil((m.memory.start + (16 << 20)) / 65536);
  const { ir, module: shell, names, features } = m.finish();
  keepRoots(ir, m);
  ir.apply(tk.std.verifySSA);
  removeDeadFunctions(shell, ir);
  return { ir, module: shell, features, names, runtime: m, image } as unknown as WholeProgram;
}

/** the cases on an engine: the mismatches against node, each described */
export function differences(cases: Case[], engine: WholeEngine, wanted?: string[][], gc: GcOptions = {}): { lines: number; mismatches: string[]; stderr: string; code: number } {
  const run = runWhole(regexpProgram(cases, gc), engine);
  const got = run.stdout.split('\n');
  const mismatches: string[] = [];
  const all = wanted ?? oracle(cases);
  let at = 0;
  let lines = 0;
  for (const [ci, c] of cases.entries()) {
    const want = all[ci];
    const have = got.slice(at, at + want.length);
    // a compile error prints one line where node's success prints several, and the reverse
    if (have[0] !== want[0]) {
      mismatches.push(`${c.origin ?? ''} /${escape(c.pattern)}/${c.flags}: ${have[0] === undefined ? '(no output)' : have[0].slice(0, 300)}, node: ${want[0].slice(0, 300)}`);
      if (have[0] === undefined || have[0].startsWith('E') !== want[0].startsWith('E')) break;
    }
    for (let i = 1; i < want.length; i++) {
      lines++;
      if (have[i] !== want[i]) {
        const s = c.subjects[i - 1];
        const ws = want[i].split(' ');
        const hs = (have[i] ?? '').split(' ');
        const k = ws.findIndex((w, j) => w !== hs[j]);
        mismatches.push(`${c.origin ?? ''} /${escape(c.pattern)}/${c.flags} on ${JSON.stringify(s.s.length > 200 ? s.s.slice(0, 200) + '…' : s.s)} from ${s.starts[k]}: ${hs[k]}, node: ${ws[k]}`);
      }
    }
    at += want.length;
    if (mismatches.length > 20) break;
  }
  return { lines, mismatches, stderr: run.stderr, code: run.code };
}
