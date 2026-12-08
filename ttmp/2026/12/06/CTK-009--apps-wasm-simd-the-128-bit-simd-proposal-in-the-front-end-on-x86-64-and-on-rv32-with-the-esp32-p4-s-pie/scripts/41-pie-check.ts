// 41-pie-check.ts — CTK-009 S4: the board's PIE results (records of 40-pie-probe.ts `sem` and `mem`) against
// packages/rv32's PIE semantics (pieExec), case by case.
//
//   node --conditions=ctk-source 41-pie-check.ts FILE.jsonl... [--only RE] [--verbose]
//
// sem records: per case the input q0..q3 and a2..a5, and the board's q0..q3, a2..a5, SAR, SAR_BYTES, CFG,
// FFT_BIT_WIDTH after `pre` and the instruction. The state before the instruction is the input plus SAR/SAR_BYTES/CFG
// as the board reports them after it (the probed instructions that do not write them leave them as they were);
// `pre` runs first when there is one. mem records: the buffer, q0/q1 and the address register before and after.
// Prints one line per probe (cases equal / cases) and the first difference; exit 1 if any case differs.
import { readFileSync } from 'node:fs';
import { pieExec, pieState, XNAMES, type PieMem } from '@go-go-golems/rv32';

const argv = process.argv.slice(2);
const only = argv.includes('--only') ? new RegExp(argv[argv.indexOf('--only') + 1]!) : null;
const verbose = argv.includes('--verbose');
const files = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--only');

const unhex = (s: string) => new Uint8Array(Buffer.from(s, 'hex'));
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
function parse(line: string): { name: string; args: number[] } {
  const t = line.trim();
  const sp = t.indexOf(' ');
  const name = sp < 0 ? t : t.slice(0, sp);
  const args = sp < 0 ? [] : t.slice(sp + 1).split(',').map((o) => o.trim()).map((o) => {
    if (/^q[0-7]$/.test(o)) return Number(o.slice(1));
    const xi = (XNAMES as readonly string[]).indexOf(o);
    if (xi >= 0) return xi;
    if (/^x\d+$/.test(o)) return Number(o.slice(1));
    return Number(o);
  });
  return { name, args };
}
const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean).map(parse);

interface Rec { kind: string; name: string; op: string; pre: string; n: number; input: string; output: string; trapped: boolean; mcause?: string; [k: string]: unknown }
const recs: Rec[] = files.flatMap((f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Rec));
const byName = new Map<string, { ok: number; all: number; first?: string }>();
const lanesText = (b: Uint8Array, w: number) => {
  const out: string[] = [];
  for (let i = 0; i < 16; i += w) {
    let v = 0;
    for (let k = w - 1; k >= 0; k--) v = v * 256 + b[i + k]!;
    out.push(v.toString(16).padStart(2 * w, '0'));
  }
  return out.join(' ');
};
const widthOf = (op: string) => (/\b(s|u)?8\b|\.8\b|s8xs8/.test(op) ? 1 : /16/.test(op) ? 2 : 4);

for (const r of recs) {
  if (only && !only.test(r.name)) continue;
  const st = byName.get(r.name) ?? { ok: 0, all: 0 };
  byName.set(r.name, st);
  if (r.trapped) {
    st.all++;
    st.first ??= `trapped: mcause ${r.mcause}`;
    continue;
  }
  if (r.kind === 'sem') {
    const inp = unhex(r.input), out = unhex(r.output);
    for (let c = 0; c < r.n; c++) {
      const i0 = c * 80, o0 = c * 96;
      const s = pieState();
      s.q.set(inp.subarray(i0, i0 + 64));
      const x = new Int32Array(32);
      const iv = new DataView(inp.buffer, inp.byteOffset + i0 + 64, 16), ov = new DataView(out.buffer, out.byteOffset + o0 + 64, 32);
      for (let k = 0; k < 4; k++) x[12 + k] = iv.getInt32(4 * k, true);
      s.sar = ov.getUint32(16, true);
      s.sarBytes = ov.getUint32(20, true);
      s.cfg = ov.getUint32(24, true);
      s.fft = ov.getUint32(28, true);
      const mem: PieMem = { load8: () => { throw new Error('no memory'); }, store8: () => { throw new Error('no memory'); }, access: () => {} };
      let err = '';
      try {
        for (const l of [...lines(r.pre), ...lines(r.op)]) pieExec(s, x, l.name, l.args, mem);
      } catch (e) {
        err = String((e as Error).message);
      }
      const got = new Uint8Array(96);
      got.set(s.q.subarray(0, 64));
      const gv = new DataView(got.buffer);
      for (let k = 0; k < 4; k++) gv.setInt32(64 + 4 * k, x[12 + k]!, true);
      gv.setUint32(80, s.sar, true);
      gv.setUint32(84, s.sarBytes, true);
      gv.setUint32(88, s.cfg, true);
      gv.setUint32(92, s.fft, true);
      const want = out.subarray(o0, o0 + 96);
      st.all++;
      if (!err && hex(got) === hex(want)) st.ok++;
      else if (!st.first || verbose) {
        const w = widthOf(r.op);
        const parts = [`case ${c}: ${r.pre ? r.pre + '; ' : ''}${r.op}${err ? `  (${err})` : ''}`];
        for (let q = 0; q < 4; q++) parts.push(`  q${q} in ${lanesText(inp.subarray(i0 + 16 * q, i0 + 16 * q + 16), w)}`);
        parts.push(`  x a2..a5 in ${[0, 1, 2, 3].map((k) => (iv.getUint32(4 * k, true) >>> 0).toString(16)).join(' ')}  sar ${s.sar}`);
        for (let q = 0; q < 4; q++) {
          const b = want.subarray(16 * q, 16 * q + 16), o = got.subarray(16 * q, 16 * q + 16);
          if (hex(b) !== hex(o)) parts.push(`  q${q} board ${lanesText(b, w)}\n     ours  ${lanesText(o, w)}`);
        }
        const tail = (b: Uint8Array) => [...Array(8).keys()].map((k) => (new DataView(b.buffer, b.byteOffset).getUint32(64 + 4 * k, true) >>> 0).toString(16)).join(' ');
        if (hex(want.subarray(64)) !== hex(got.subarray(64))) parts.push(`  a2..a5 sar sarb cfg fft board ${tail(want)}\n                          ours  ${tail(got)}`);
        const text = parts.join('\n');
        if (!st.first) st.first = text;
        else console.log(text);
      }
    }
  } else if (r.kind === 'mem') {
    // the buffer (64 bytes of 0x40 + i) at base B = 0x1000 (16-aligned); a2 = B + offset; a3 = x
    const B = 0x1000;
    const buf = new Uint8Array(64);
    for (let i = 0; i < 64; i++) buf[i] = (((r['pat'] as number | undefined) ?? 0x40) + i) & 255;
    const mem: PieMem = {
      load8: (a) => { if (a < B || a >= B + 64) throw new Error(`load outside the buffer at +${a - B}`); return buf[a - B]!; },
      store8: (a, v) => { if (a < B || a >= B + 64) throw new Error(`store outside the buffer at +${a - B}`); buf[a - B] = v; },
      access: () => {},
    };
    const s = pieState();
    s.q.set(unhex(r['q0in'] as string), 0);
    s.q.set(unhex(r['q1in'] as string), 16);
    const x = new Int32Array(32);
    x[12] = B + (r['offset'] as number);
    x[13] = r['x'] as number;
    let err = '';
    try {
      for (const l of lines(r.op)) pieExec(s, x, l.name, l.args, mem);
    } catch (e) {
      err = String((e as Error).message);
    }
    const ours = { q0: hex(s.q.subarray(0, 16)), q1: hex(s.q.subarray(16, 32)), q2: hex(s.q.subarray(32, 48)), regDelta: x[12]! - B - (r['offset'] as number), sarBytes: s.sarBytes, buffer: hex(buf) };
    const board = { q0: r['q0'], q1: r['q1'], q2: r['q2'], regDelta: r['regDelta'], sarBytes: r['sarBytes'], buffer: r['buffer'] };
    st.all++;
    if (!err && JSON.stringify(ours) === JSON.stringify(board)) st.ok++;
    else if (!st.first || verbose) {
      const t = `offset ${r['offset']}: ${r.op}${err ? ` (${err})` : ''}\n  board ${JSON.stringify(board)}\n  ours  ${JSON.stringify(ours)}`;
      if (!st.first) st.first = t;
      else console.log(t);
    }
  }
}
let bad = 0;
for (const [name, st] of byName) {
  const ok = st.ok === st.all;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'DIFF'} ${name.padEnd(28)} ${st.ok}/${st.all}`);
  if (!ok && st.first) console.log(st.first.split('\n').map((l) => '     ' + l).join('\n'));
}
console.log(`${byName.size} probes, ${bad} with differences`);
process.exit(bad ? 1 : 0);
