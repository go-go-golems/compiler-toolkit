// v8c-04-annotate.mjs OUT_DIR KERNEL — reads v8c-03-dump-v8.sh's dump of one kernel and prints what analysis/01 quotes:
// the compile and its inlined functions; per TurboFan phase the counts of the operations that matter; the map checks,
// field loads and stores and allocations of the last graph by source line (an inlined node has no bytecode site: its
// source position and inlining id name the line and the inlined function); which map checks and loads load
// elimination removed; the disassembly's size, calls and deopt exits.
import { readFileSync } from 'node:fs';
const [dir, k] = process.argv.slice(2);
const N = { sched: 200000, props: 200000, nbody: 2000 }[k];
const src = readFileSync(`${dir}/${k}-${N}.js`, 'utf8');
const load = n => { const j = JSON.parse(readFileSync(`${dir}/dump/${k}.${n}.json`, 'utf8')); if (!j.ok) throw new Error(`${n}: ${j.error}`); return j.value; };
const meta = load('meta');
const inlined = meta.compiles.at(-1).inlined;
// a position → "line L: text" in the kernel's own file (apps/js/bench/K.js: one line less than the captured program)
const where = p => {
  if (p == null || p < 0) return '?';
  const pre = src.slice(0, p);
  const line = pre.split('\n').length;
  return `L${line - 1}:${p - pre.lastIndexOf('\n')} ${src.split('\n')[line - 1].trim()}`;
};
const fnOf = r => (r['attrs.inlining'] ?? -1) < 0 ? meta.compiles.at(-1).function : inlined[r['attrs.inlining']];
const key = r => `${fnOf(r)} | ${where(r['attrs.position'])}`;
const section = t => console.log(`\n## ${t}`);

section('compile');
console.log(JSON.stringify(meta.compiles.map(c => ({ fn: c.function, compile: c.compile, osr: c.osr, codeSize: c.codeSize, invocations: c.invocations, deopts: c.deopts, inlined: c.inlined }))));
console.log('tiers:', meta.tiers.map(t => `${t.n} (${t.bytecode} B): ${t.tiers}`).join('; '));
console.log('deopts:', JSON.stringify(meta.deopts));

section('per phase (turbofan)');
const OPS = ['CheckMaps', 'CompareMaps', 'MapGuard', 'LoadField', 'StoreField', 'LoadElement', 'StoreElement', 'JSCall', 'JSConstruct', 'JSCreate', 'JSCreateLiteralObject', 'Call', 'Allocate', 'AllocateRaw', 'FinishRegion', 'CheckHeapObject', 'CheckSmi', 'CheckNumber', 'CheckedTaggedToFloat64', 'ChangeFloat64ToTagged', 'ChangeTaggedToFloat64', 'TypeGuard', 'ObjectState', 'TypedObjectState', 'CheckIf', 'DeoptimizeIf', 'DeoptimizeUnless'];
for (const ph of load('phases')) console.log(`${ph.stage.replace('V8.TF', '').padEnd(22)} ${String(ph.nodes).padStart(4)} nodes; ${OPS.filter(o => ph.ops[o]).map(o => `${o} ${ph.ops[o]}`).join(', ')}`);
section('per phase (turboshaft)');
for (const ph of load('tsphases')) console.log(`${ph.stage.replace('V8.TF', '').padEnd(40)} ${String(ph.nodes).padStart(4)} ops; ${Object.entries(ph.ops).filter(([o]) => /Map|Load|Store|Allocate|Call|Deopt|Check|Change|Convert/.test(o)).map(([o, n]) => `${o} ${n}`).join(', ')}`);

const byLine = (rows, re) => {
  const h = new Map();
  for (const r of rows) if (re.test(r.op)) { const kk = `${r.op} ${r.op === 'LoadField' || r.op === 'StoreField' ? r.label.replace(/^\w+/, '') : r.label.includes('CheckMaps') || r.label.includes('CompareMaps') ? '[' + (r.label.match(/0x[0-9a-f]+/g) ?? []).length + ' maps]' : ''} @ ${key(r)}`; h.set(kk, (h.get(kk) ?? 0) + 1); }
  return [...h].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([kk, n]) => `${n}x ${kk}`);
};
const last = load('nodes.V8.TFEarlyOptimization');
section('last graph: map checks by source line');
byLine(last, /^(CheckMaps|CompareMaps)$/).forEach(l => console.log(l));
section('last graph: field loads and stores by source line');
byLine(last, /^(LoadField|StoreField)$/).forEach(l => console.log(l));
section('last graph: element access, allocations, calls, number conversions');
byLine(last, /^(LoadElement|StoreElement|Allocate|AllocateRaw|Call|ChangeFloat64ToTagged|CheckedTaggedToFloat64|ChangeTaggedToFloat64)$/).forEach(l => console.log(l));

section('load elimination: what it removed (ids present after loop peeling, gone after load elimination)');
const peel = load('nodes.V8.TFLoopPeeling'), le = load('nodes.V8.TFLoadElimination');
const leIds = new Set(le.map(r => r.id));
for (const op of ['CheckMaps', 'LoadField', 'StoreField']) {
  const gone = peel.filter(r => r.op === op && !leIds.has(r.id));
  console.log(`${op}: ${peel.filter(r => r.op === op).length} → ${le.filter(r => r.op === op).length} (${gone.length} removed)`);
  const h = new Map();
  for (const r of gone) { const kk = `${op === 'CheckMaps' ? '' : r.label + ' '}@ ${key(r)}`; h.set(kk, (h.get(kk) ?? 0) + 1); }
  for (const [kk, n] of [...h].sort((a, b) => a[0] < b[0] ? -1 : 1)) console.log(`  removed ${n}x ${kk}`);
}
section('inlining phase: allocations and their fate');
const inl = load('nodes.V8.TFInlining'), ea = load('nodes.V8.TFEscapeAnalysis');
const eaIds = new Set(ea.map(r => r.id));
for (const r of inl.filter(r => /^(Allocate|AllocateRaw|JSCreate|JSCreateLiteralObject|JSCreateEmptyLiteralObject|JSCreateArray)$/.test(r.op)))
  console.log(`${r.id} ${r.label} @ ${key(r)}: ${eaIds.has(r.id) ? 'kept by escape analysis' : 'gone after escape analysis'}`);
console.log(`escape analysis: ${OPS.filter(o => /Allocate|ObjectState|FinishRegion/.test(o)).map(o => `${o} ${le.filter(r => r.op === o).length} → ${ea.filter(r => r.op === o).length}`).join(', ')}`);

section('disassembly');
const dis = load('disasm');
const ins = dis.split('\n').filter(l => /^0x[0-9a-f]+\s+[0-9a-f]+\s+[0-9a-f]+\s/.test(l));
const size = dis.match(/Instructions \(size = (\d+)\)/);
console.log(`instructions ${ins.length}, size ${size?.[1]}; calls ${ins.filter(l => /\bcall\b/.test(l)).length}; jumps to deopt exits ${ins.filter(l => /\bj\w+\s+0x[0-9a-f]+\s+\(?.*(Deopt|deopt)/.test(l)).length}`);
console.log(`cmpl with an immediate (compressed map compares) ${ins.filter(l => /cmpl \[.*\],0x[0-9a-f]+/.test(l)).length}`);
const calls = new Map(); for (const l of ins.filter(l => /\bcall\b/.test(l))) { const m = l.match(/\(([^)]+)\)/); const t = m ? m[1] : l.replace(/^.*call\s+/, ''); calls.set(t, (calls.get(t) ?? 0) + 1); }
console.log('call targets:', [...calls].map(([t, n]) => `${t} ${n}`).join('; '));
