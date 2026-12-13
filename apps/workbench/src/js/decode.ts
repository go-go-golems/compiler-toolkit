// Project only the fields the views consume. Never pass an imported artifact to a worker.
import { cleanPath } from '@go-go-golems/ctk-workbench';
import type { CompileTrace, Diagnostic, IRSnapshot, LineageResult, ValueId } from '@go-go-golems/ctk-workbench';
import { format } from './capture.ts';
import type { Capture, Listing } from './capture.ts';
import { isNative } from './targets.ts';

function requireField(ok: unknown, field: string): asserts ok {
  if (!ok) throw Error('Invalid JS capture · ' + field);
}
function object(x: unknown) {
  requireField(x && typeof x === 'object' && !Array.isArray(x), 'object expected');
  return x as Record<string, unknown>;
}
function array(x: unknown): unknown[] {
  requireField(Array.isArray(x), 'array expected');
  return x;
}
function text(x: unknown) {
  requireField(typeof x === 'string', 'text expected');
  return x;
}
function flag(x: unknown) {
  requireField(typeof x === 'boolean', 'boolean expected');
  return x;
}
function number(x: unknown) {
  requireField(typeof x === 'number' && Number.isFinite(x) && x >= 0, 'nonnegative number expected');
  return x;
}
function index(x: unknown, length = Infinity) {
  const i = number(x);
  requireField(Number.isSafeInteger(i) && i < length, 'index out of range');
  return i;
}

function lineage(value: unknown): LineageResult {
  const v = object(value);
  return {
    ref: text(v.ref), fn: text(v.fn), text: text(v.text),
    history: array(v.history).map(text), uses: array(v.uses).map(text), args: array(v.args).map(text),
    rows: array(v.rows).map(item => {
      const r = object(item);
      return { ir: text(r.ir), text: text(r.text), how: text(r.how) };
    }),
  };
}

function identity(v: Record<string, unknown>): Partial<ValueId> {
  return { id: v.id === undefined ? undefined : index(v.id), from: v.from === undefined ? undefined : array(v.from).map(x => index(x)) };
}

function snapshot(value: unknown): IRSnapshot {
  const s = object(value);
  const lines = array(s.lines);
  const blocks = array(s.blocks).map(item => {
    const b = object(item);
    return { name: text(b.name), line: index(b.line, lines.length), succs: array(b.succs).map(text) };
  });
  const names = new Set(blocks.map(b => b.name));
  for (const [i, b] of blocks.entries()) {
    requireField(!i || b.line > blocks[i - 1].line, 'block order');
    requireField(b.succs.every(name => names.has(name)), 'unknown successor');
  }
  let events: IRSnapshot['events'];
  if (s.events !== undefined) {
    events = {};
    for (const [id, list] of Object.entries(object(s.events))) events[index(Number(id))] = array(list).map(text);
  }
  return {
    fn: text(s.fn), ir: text(s.ir), blocks, events,
    params: s.params === undefined ? undefined : array(s.params).map(item => {
      const p = object(item);
      return { ref: text(p.ref), ...identity(p), id: index(p.id) };
    }),
    lines: lines.map(item => {
      const l = object(item);
      return {
        text: text(l.text), help: l.help === undefined ? undefined : text(l.help),
        ...identity(l),
        ref: l.ref === undefined ? undefined : text(l.ref),
        loc: l.loc === undefined ? undefined : text(l.loc),
        block: l.block === undefined ? undefined : index(l.block, blocks.length),
        lineage: l.lineage === undefined ? undefined : lineage(l.lineage),
      };
    }),
  };
}

function trace(value: unknown): CompileTrace {
  const t = object(value);
  const functions: CompileTrace['functions'] = Object.create(null);
  for (const [name, steps] of Object.entries(object(t.functions))) {
    functions[name] = array(steps).map(item => {
      const s = object(item);
      return {
        seq: index(s.seq), stage: text(s.stage), group: text(s.group), changed: flag(s.changed),
        removed: s.removed === undefined ? undefined : flag(s.removed),
        ir: s.ir === undefined ? undefined : snapshot(s.ir),
      };
    });
  }
  return {
    functions,
    stages: array(t.stages).map(item => {
      const s = object(item);
      return { name: text(s.name), group: text(s.group), ms: number(s.ms), runs: index(s.runs) };
    }),
  };
}

function listing(value: unknown, target: string): Listing {
  const o = object(value);
  requireField(o.target === target, 'listing target');
  const body = text(o.text);
  const count = body.split('\n').length;
  const entries: Listing['index'] = Object.create(null);
  for (const [name, line] of Object.entries(object(o.index))) entries[name] = index(line, count);
  const notes: NonNullable<Listing['notes']> = Object.create(null);
  if (o.notes !== undefined) for (const [key, value] of Object.entries(object(o.notes))) {
    const n = object(value);
    notes[index(Number(key), count)] = { help: text(n.help), loc: n.loc === undefined ? undefined : text(n.loc) };
  }
  let code: Listing['code'];
  if (o.code !== undefined) {
    code = Object.create(null) as NonNullable<Listing['code']>;
    for (const [key, value] of Object.entries(object(o.code))) {
      const c = object(value);
      code[index(Number(key), count)] = {
        values: c.values === undefined ? undefined : array(c.values).map(x => index(x)), part: c.part === undefined ? undefined : text(c.part),
        reads: c.reads === undefined ? undefined : array(c.reads).map(text), writes: c.writes === undefined ? undefined : array(c.writes).map(text),
        does: c.does === undefined ? undefined : text(c.does), target: c.target === undefined ? undefined : index(c.target, count),
      };
    }
  }
  let symbols: Listing['symbols'];
  if (o.symbols !== undefined) {
    const table: NonNullable<Listing['symbols']> = Object.create(null);
    for (const [key, value] of Object.entries(object(o.symbols))) {
      const start = index(Number(key), count);
      const s = object(value);
      const end = index(s.end, count + 1);
      const name = text(s.name);
      requireField(start < end && entries[name] === start, 'function range');
      table[start] = { name, end, offset: index(s.offset) };
    }
    symbols = table;
  }
  return { target, text: body, ms: number(o.ms), index: entries, notes, symbols, code, trace: trace(o.trace) };
}

export function decodeCapture(json: string): Capture {
  const c = object(JSON.parse(json));
  requireField(c.format === format, 'expected ' + format);
  const target = text(c.target);
  requireField(isNative(target), 'native target');
  requireField(c.mode === 'body' || c.mode === 'script', 'source mode');
  const file = text(c.file);
  requireField(file === cleanPath(file), 'entry file');
  const s = object(c.summary);
  requireField(s.ok === true, 'successful compilation expected');
  const diagnostics = array(s.diagnostics).map((item): Diagnostic => {
    const d = object(item);
    requireField(d.severity === 'warning' || d.severity === 'note', 'diagnostic severity');
    return {
      severity: d.severity, message: text(d.message), file: d.file === undefined ? undefined : text(d.file),
      line: d.line === undefined ? undefined : index(d.line), col: d.col === undefined ? undefined : index(d.col),
    };
  });
  const functions = array(s.functions).map(item => {
    const f = object(item);
    return { name: text(f.name), size: index(f.size) };
  });
  const source = text(c.source);
  const stats = { lines: source.split('\n').length, files: 1, functions: functions.length };
  const summary = { ok: true, diagnostics, functions, files: [file], ms: number(s.ms), trace: trace(s.trace), stats };
  const assembly = listing(c.assembly, target);
  requireField(Object.keys(assembly.trace.functions).some(fn => summary.trace.functions[fn]?.length), 'no traced JS function');
  return {
    maxCallee: index(c.maxCallee), eliminateLoads: flag(c.eliminateLoads),
    format, file, source, mode: c.mode, optimize: flag(c.optimize), train: flag(c.train), target,
    summary, bytecode: listing(c.bytecode, 'bytecode'), assembly,
  };
}
