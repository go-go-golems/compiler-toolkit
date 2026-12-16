// lib/sfi.js — Chapter 4's software fault isolation pass. It rewrites a program in the book's WAT (flat form, one
// instruction per line) so that every load and store is confined to the program's sandbox by code the program carries,
// instead of by the engine:
//
//   mode 'check'  an explicit bounds check before every access: trap unless address + offset + width ≤ the sandbox's
//                 size (the check compiler-toolkit's --checked build inserts as mem.check)
//   mode 'mask'   Wahbe et al.'s sandboxing: clear the address's high bits, so that it lands inside the sandbox whatever
//                 its value (no trap: a wild address becomes some address of the program's own)
//   mode 'base'   relocation only: add the sandbox's base and confine nothing (with `region`: the unsafe baseline)
//
// Without `region` the sandbox is the instance's own linear memory. With `region: R` (a power of two) it is R bytes
// at a base the kernel chooses inside a memory shared by several processes (§4.6): every address gets the base
// added, read from the global $sfi_base, which the kernel sets at spawn; the module's memory is declared empty and its
// data segments are returned for the kernel to copy into the region.
//
//   const { sfi } = require('book:lib/sfi');
//   const r = sfi(src, { mode: 'check' });   // → { src, origin, accesses: { loads, stores }, cost: { load, store }, data, limits }
//   origin[i] is the input line that output line i comes from, or −1 for a line the pass inserted.
//   r.src is WAT again: assemble it with wat(r.src) and run it anywhere.
const { wat } = require('book:lib/wat');
const { decode } = require('book:lib/machine');

const WIDTH = { 'i32.load': 4, 'i32.load8_s': 1, 'i32.load8_u': 1, 'i32.load16_s': 2, 'i32.load16_u': 2, 'i32.store': 4, 'i32.store8': 1, 'i32.store16': 2 };
const ACCESS = /^(i32\.(?:load|store)(?:8_[su]|16_[su]|8|16)?)((?:\s+(?:offset|align)=\d+)*)\s*(\)*)\s*$/;
// steps a passing check adds, per access: the instructions the pass inserts that execute when the access is in bounds
const COST = {
  check: { load: 5, store: 7 }, mask: { load: 2, store: 4 },
  'check+region': { load: 7, store: 9 }, 'mask+region': { load: 4, store: 6 }, 'base+region': { load: 2, store: 4 },
};

function sfi(src, { mode = 'check', region = null } = {}) {
  if (!['check', 'mask', 'base'].includes(mode)) throw new Error(`sfi: unknown mode ${mode}`);
  if (mode === 'base' && !region) throw new Error("sfi: mode 'base' needs a region");
  if (region && (region & (region - 1))) throw new Error('sfi: a region is a power of two bytes');
  const mod = decode(wat(src));
  const bytes = mod.memory ? mod.memory.min * 65536 : 0;
  const lines = src.split('\n'), out = [], origin = [], accesses = { loads: 0, stores: 0 };
  // the distinct offset + width values E of the program's accesses: one limit global each (mode check, no region)
  const limits = new Set();
  if (mode === 'check' && !region) for (const l of lines) { const m = l.trim().match(ACCESS); if (m) limits.add(+((m[2].match(/offset=(\d+)/) || [])[1] || 0) + WIDTH[m[1]]); }
  let header = -1, needA = false, needV = false;
  const fixHeader = () => {
    if (header < 0) return;
    out[header] += (needA ? ' (local $sfi_a i32)' : '') + (needV ? ' (local $sfi_v i32)' : '');
    needA = needV = false;
  };
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li], t = line.trim(), pad = line.slice(0, line.length - line.trimStart().length);
    const keep = (x) => { out.push(x); origin.push(li); }, add = (x) => { out.push(pad + x); origin.push(-1); };
    if (t.startsWith('(func')) { fixHeader(); header = out.length; keep(line); continue; }
    if (region && /^\(data\b/.test(t)) continue;                                     // the kernel copies data into the region
    if (region && /^\(memory\b/.test(t)) { keep(line.replace(/\d+(\s*\d+)?\)\s*$/, '0)')); continue; }
    if (/^memory\.(size|grow)\b/.test(t)) {
      if (region) throw new Error('sfi: a process in a region cannot use memory.size or memory.grow');
      if (mode === 'mask' && t.startsWith('memory.grow')) throw new Error('sfi: the mask is fixed, so mode mask refuses memory.grow');
      keep(line);
      if (t.startsWith('memory.grow')) for (const E of limits) ['memory.size', 'i32.const 16', 'i32.shl', `i32.const ${E}`, 'i32.sub', `global.set $sfi_lim${E}`].forEach(add);
      continue;
    }
    const m = t.match(ACCESS);
    if (!m) { keep(line); continue; }
    const [, op, memarg, close] = m, w = WIDTH[op], off = +((memarg.match(/offset=(\d+)/) || [])[1] || 0), E = off + w;
    const store = op.includes('store');
    store ? accesses.stores++ : accesses.loads++;
    if (store) { add('local.set $sfi_v'); needV = true; }                                // the value waits in a local
    if (mode === 'check') {
      const size = region || bytes;
      if (E > size) throw new Error(`sfi: ${op} offset=${off} can never be in bounds of a ${size}-byte sandbox`);
      add('local.tee $sfi_a');                                                          // keep the address
      add(region ? `i32.const ${region - E}` : `global.get $sfi_lim${E}`);              // the last address the access may use
      ['i32.gt_u', 'if', '  unreachable', 'end', 'local.get $sfi_a'].forEach(add);       // past it: trap
      needA = true;
    } else if (mode === 'mask') {
      const size = region || 2 ** Math.ceil(Math.log2(Math.max(bytes, 1)));
      add(`i32.const ${size - 1}`); add('i32.and');                                     // keep the low bits only
    }
    if (region) { add('global.get $sfi_base'); add('i32.add'); }                         // relative to the region
    if (store) add('local.get $sfi_v');
    out.push(pad + op + memarg + close); origin.push(li);                                // the access itself, unchanged
  }
  fixHeader();
  // module fields: the limits (memory size minus offset + width, one per distinct E), or the region's base
  const fields = region ? ['  (global $sfi_base (mut i32) (i32.const 0))']
    : [...limits].sort((a, b) => a - b).map((E) => `  (global $sfi_lim${E} (mut i32) (i32.const ${bytes - E}))`);
  let baseGlobal = null;
  if (fields.length) {
    const at = out.findIndex((l) => /^\s*\(memory\b/.test(l));
    baseGlobal = out.slice(0, at + 1).filter((l) => /^\s*\(global\b/.test(l)).length;   // index of the first global the pass adds
    out.splice(at + 1, 0, ...fields); origin.splice(at + 1, 0, ...fields.map(() => -1));
  }
  const key = mode + (region ? '+region' : '');
  return { src: out.join('\n'), origin, accesses, cost: COST[key], data: mod.datas.map((d) => ({ offset: d.offset, bytes: d.bytes })),
    limits: [...limits].sort((a, b) => a - b), baseGlobal: region ? baseGlobal : null, mode, region };
}

// The same check one level down, on compiler-toolkit's Mid (Chapter 2): a mem.check before every load and store, as
// boundsChecks in compiler-toolkit's packages/mid/src/legalize.ts does. The book's bundle (lib/ctk.js) does not export
// that pass, so here it is again, for the i32 accesses of the book's subset. It marks the module, and the toolkit's
// interpreter then runs it strictly: an access that no mem.check covered is an error.
function midBoundsChecks(tk) {
  return tk.pass('bounds-checks').run((fn) => {
    if (fn.module) fn.module.meta.boundsChecked = true;
    for (const v of [...fn.values()]) {
      const m = /^i32\.(?:load|store)(8|16)?/.exec(v.kind);
      if (m) fn.builder(v)['mem.check'](v.args[0], { offset: v.attrs.offset, bytes: m[1] ? m[1] / 8 : 4 });
    }
  });
}

module.exports = { sfi, midBoundsChecks, COST, WIDTH };
