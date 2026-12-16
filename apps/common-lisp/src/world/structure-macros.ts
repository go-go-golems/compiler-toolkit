import { isString } from './array-text.ts';
import { spelling } from './package-macros.ts';
import { arrayDimension } from './arrays.ts';
import { fault } from './faults.ts';
import type { Machine } from './machine.ts';
import type { Syntax } from './syntax.ts';
import type { Word } from './heap.ts';

type Field = { name: Word; type: Word; fixed: boolean; init?: Word };

/** Lower a BOA lambda list to an ordinary one. Explicit defaults and
 * supplied-p variables stay in the original lexical binding order. */
function constructorBody(s: Syntax, name: Word, fields: Field[], boa?: Word) {
  const w = s.world, h = w.heap;
  const indices = new Map(fields.map((field, i) => [w.symbol(field.name).name, i]));
  const init = (i: number) => s.internal('STRUCTURE-DEFAULT', s.quote(name), h.integer(BigInt(i)));
  const values = fields.map((_, i) => init(i));
  const args: Word[] = [], omitted: Word[] = [];
  if (boa === undefined) {
    // Slot names can be constants or dynamically special. Bind only fresh
    // symbols in a keyword constructor, including when defaults refer out.
    args.push(w.cl('&KEY'));
    for (const [key, i] of indices) {
      const v = s.fresh(key);
      args.push(s.list(s.list(w.keyword(key), v), init(i)));
      values[i] = v;
    }
  } else {
    let group = '';
    for (const x of s.items(boa)) {
      const marker = s.name(x);
      if (marker?.startsWith('&')) {
        args.push(x);
        group = marker;
        continue;
      }
      const spec = h.kind(x) === 'pair' ? s.items(x) : [x];
      const key = spec[0];
      const variable = group === '&KEY' && h.kind(key) === 'pair' ? s.items(key)[1] : key;
      const i = indices.get(w.symbol(variable).name);
      if (i !== undefined) values[i] = variable;
      // &AUX without an initform deliberately suppresses initialization.
      if (i !== undefined && spec.length === 1 && group === '&AUX') omitted.push(h.integer(BigInt(i)));
      const implicit = i !== undefined && spec.length === 1 && (group === '&OPTIONAL' || group === '&KEY');
      args.push(implicit ? s.list(key, init(i)) : x);
    }
  }
  return [s.list(...args), s.internal('MAKE-STRUCTURE', s.quote(name), s.quote(s.list(...omitted)), ...values)];
}

export function structureDefinition(m: Machine, s: Syntax, args: Word[]): Word {
  const w = s.world, h = w.heap, nil = w.nil;
  if (!args.length) fault('missing structure name');
  const item = (x: Word) => h.kind(x) === 'symbol' ? [x] : s.items(x);
  const [name, ...options] = item(args[0]);
  const symbol = (x: Word) => {
    if (x === undefined || h.kind(x) !== 'symbol') fault('expected structure symbol');
    return w.symbol(x).name;
  };
  const label = symbol(name);
  const pkg = w.currentPackage(n => m.value(n));
  const keyword = (x: Word) => {
    if (w.symbol(x).home !== w.package('KEYWORD')) fault('expected structure keyword');
    return symbol(x);
  };
  const opts = new Map<string, Word[]>(), constructors: Word[][] = [];
  for (const option of options) {
    const [k, ...params] = item(option), key = keyword(k);
    if (key === 'CONSTRUCTOR') {
      if (params.length > 2) fault('invalid constructor option');
      constructors.push(params);
      continue;
    }
    if (opts.has(key)) fault('duplicate structure option ' + key);
    switch (key) {
      case 'CONC-NAME': case 'PREDICATE': case 'COPIER': case 'PRINT-FUNCTION': case 'PRINT-OBJECT':
        if (params.length > 1) fault('unexpected argument to ' + key);
        break;
      case 'TYPE': case 'INITIAL-OFFSET':
        if (params.length !== 1) fault('expected one argument to ' + key);
        break;
      case 'INCLUDE': if (!params.length) fault('missing parent structure'); break;
      case 'NAMED': if (params.length) fault('unexpected argument to NAMED'); break;
      default: fault('unknown structure option ' + key);
    }
    opts.set(key, params);
  }
  const option = (key: string) => opts.get(key)?.[0];
  const typed = option('TYPE'), named = opts.has('NAMED');
  if (typed === undefined && (named || opts.has('INITIAL-OFFSET'))) fault('named marker or offset requires :TYPE');
  if (opts.has('PRINT-OBJECT') && opts.has('PRINT-FUNCTION')) fault('conflicting structure printers');
  const printKey = opts.has('PRINT-OBJECT') ? 'PRINT-OBJECT' : opts.has('PRINT-FUNCTION') ? 'PRINT-FUNCTION' : undefined;
  if (typed !== undefined && printKey) fault('typed structure cannot define a printer');
  const include = option('INCLUDE');
  const parent = include === undefined ? undefined : w.structures.require(include);
  const prefixName = option('CONC-NAME');
  const prefix = !opts.has('CONC-NAME') ? label + '-' : prefixName === undefined || prefixName === nil ? undefined :
    spelling(w, prefixName);
  const fields: Field[] = parent?.fields.map(({ name, type, fixed }) => ({ name, type, fixed })) ?? [];
  const names = new Map(fields.map((f, i) => [symbol(f.name), i]));
  const override = new Set<number>();
  function add(spec: Word, inherited: boolean) {
    const [key, value = nil, ...pairs] = item(spec);
    const id = symbol(key), index = names.get(id);
    if (pairs.length % 2) fault('unpaired slot option');
    if (inherited && index === undefined) fault('unknown inherited slot ' + id);
    if (index !== undefined && (!inherited || override.has(index))) fault('duplicate structure slot ' + id);
    const field: Field = index === undefined ? { name: key, type: w.t, fixed: false } : fields[index];
    field.init = s.call('FUNCTION', s.call('LAMBDA', nil, value));
    const seen = new Set<string>();
    for (let j = 0; j < pairs.length; j += 2) {
      const k = keyword(pairs[j]);
      if (seen.has(k)) fault('duplicate slot option ' + k);
      seen.add(k);
      if (k === 'TYPE') field.type = pairs[j + 1];
      else if (k === 'READ-ONLY') {
        if (field.fixed && pairs[j + 1] === nil) fault('cannot make a read-only slot writable');
        field.fixed = pairs[j + 1] !== nil;
      } else fault('unknown slot option ' + k);
    }
    if (index === undefined) { names.set(id, fields.length); fields.push(field); }
    else override.add(index);
  }
  for (const slot of opts.get('INCLUDE')?.slice(1) ?? []) add(slot, true);
  const doc = args.length > 1 && isString(h, args[1]) ? args[1] : undefined;
  for (const slot of args.slice(doc === undefined ? 1 : 2)) add(slot, false);
  const forms: Word[] = [];
  const defun = (fn: Word, vars: Word, body: Word) => forms.push(s.call('DEFUN', fn, vars, body));
  const q = s.quote(name), instance = s.fresh('OBJECT'), value = s.fresh('VALUE');
  const inheritedReaders = new Set(parent?.readers);
  const descriptions = fields.map((f, i) => {
    const reader = prefix === undefined ? f.name : pkg.intern(prefix + symbol(f.name));
    const index = h.integer(BigInt(i));
    if (!inheritedReaders.has(reader)) {
      defun(reader, s.list(instance), s.internal('STRUCTURE-REF', q, index, instance));
      if (!f.fixed) defun(s.call('SETF', reader), s.list(value, instance), s.internal('STRUCTURE-SET', q, index, instance, value));
    }
    return s.call('LIST', s.quote(f.name), s.quote(reader), s.quote(f.type), f.fixed ? w.t : nil, f.init ?? nil);
  });
  const copier = option('COPIER') ?? pkg.intern('COPY-' + label);
  if (copier !== nil) defun(copier, s.list(instance), s.internal('STRUCTURE-COPY', q, instance));
  if (typed === undefined || named) {
    const pred = option('PREDICATE') ?? pkg.intern(label + '-P');
    if (pred !== nil) defun(pred, s.list(instance), s.internal('STRUCTURE-P', q, instance));
  } else if ((option('PREDICATE') ?? nil) !== nil) fault('predicate requires a named structure', 'SIMPLE-ERROR');
  if (!constructors.length) constructors.push([]);
  let standard = nil;
  for (const [fn = pkg.intern('MAKE-' + label), boa] of constructors) {
    symbol(fn);
    if (fn === nil) {
      if (constructors.length !== 1 || boa !== undefined) fault('conflicting constructor options');
    } else if (boa === undefined) {
      if (standard === nil) standard = fn;
      forms.push(s.internal('PUBLISH-CONSTRUCTOR', q, s.quote(fn)));
    } else {
      const [params, body] = constructorBody(s, name, fields, boa);
      defun(fn, params, body);
    }
  }
  const ctor = standard === nil ? nil : s.call('FUNCTION', s.call('LAMBDA', ...constructorBody(s, name, fields)));
  const print = printKey && option(printKey);
  const printer = !print ? nil : h.kind(print) === 'symbol' ? s.quote(print) : s.call('FUNCTION', print);
  const pad = option('INITIAL-OFFSET') ?? 0n;
  arrayDimension(w, pad);
  const install = s.internal('INSTALL-STRUCTURE', q, s.quote(include ?? nil), s.quote(typed ?? nil), named ? w.t : nil,
    pad, s.call('LIST', ...descriptions), s.quote(standard), ctor, printKey ? w.keyword(printKey) : nil, printer, doc ?? nil);
  const phases = s.list(w.keyword('COMPILE-TOPLEVEL'), w.keyword('LOAD-TOPLEVEL'), w.keyword('EXECUTE'));
  return s.call('PROGN', s.call('EVAL-WHEN', phases, install), ...forms, q);
}
