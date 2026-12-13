import { call } from './calls.ts';
import { RtqError } from './ast.ts';
import type { BinaryExpr, Expr, FieldExpr, IndexExpr, NewExpr, NumberLit } from './ast.ts';
import { NARROW, SMI, findField, isMachine, isSubtype, isTagged, lineage, machine, show, tagged } from './types.ts';
import type { ClassType, MachineName, Type } from './types.ts';
import type { Checker } from './check.ts';
import type { Ctx } from './scope.ts';

const COMPARE = new Set(['==', '!=', '<', '<=', '>', '>=']);
function integerOps(p: 'i32' | 'i64', signed: boolean): Record<string, string> {
  const s = signed ? 's' : 'u';
  return {
    '+': `${p}.add`, '-': `${p}.sub`, '*': `${p}.mul`, '/': `${p}.div_${s}`, '%': `${p}.rem_${s}`,
    '&': `${p}.and`, '|': `${p}.or`, '^': `${p}.xor`, '<<': `${p}.shl`, '>>': `${p}.shr_${s}`, '>>>': `${p}.shr_u`,
    '==': `${p}.eq`, '!=': `${p}.ne`, '<': `${p}.lt_${s}`, '<=': `${p}.le_${s}`, '>': `${p}.gt_${s}`, '>=': `${p}.ge_${s}`,
  };
}
/** the binary operators of each machine type */
const OPS: Partial<Record<MachineName, Record<string, string>>> = {
  int32: integerOps('i32', true),
  intptr: integerOps('i32', true),
  uint32: integerOps('i32', false),
  int64: integerOps('i64', true),
  uint64: integerOps('i64', false),
  float64: { '+': 'f64.add', '-': 'f64.sub', '*': 'f64.mul', '/': 'f64.div', '==': 'f64.eq', '!=': 'f64.ne', '<': 'f64.lt', '<=': 'f64.le', '>': 'f64.gt', '>=': 'f64.ge' },
  bool: { '==': 'i32.eq', '!=': 'i32.ne', '&': 'i32.and', '|': 'i32.or', '^': 'i32.xor' },
  RawPtr: { '==': 'i32.eq', '!=': 'i32.ne' },
};
const MIX_HINT = 'machine values and tagged values do not mix: SmiTag, SmiUntag, SmiToFloat64 and AllocateHeapNumber convert';

/** why a value of type t is not of type want, when a conversion would help */
export function hint(t: Type, want: Type): string {
  return t.kind !== want.kind && !isMachine(t, 'void') && !isMachine(want, 'void') ? ` (${MIX_HINT})` : '';
}

// ---------------------------------------------------------------- expressions
export function expr(this: Checker, e: Expr, ctx: Ctx, expected?: Type): Type {
  const t = inferExpression(this, e, ctx, expected);
  this.out.typeOf.set(e, t);
  return t;
}
function inferExpression(checker: Checker, e: Expr, ctx: Ctx, expected?: Type): Type {
  switch (e.kind) {
    case 'number':
      return literal(checker, e, e, false, expected);
    case 'bool':
      return machine('bool');
    case 'string': {
      const c = checker.out.classes.get('String');
      if (!c) throw new RtqError(e.pos, 'a string constant needs the class String');
      return tagged([c], 'String');
    }
    case 'index':
      return index(checker, e, ctx);
    case 'new':
      return newObject(checker, e, ctx);
    case 'name': {
      const v = ctx.scope.get(e.name);
      if (!v) throw new RtqError(e.pos, checker.out.callables.has(e.name) ? `${e.name} is a callable: call it with (…)` : `unknown name ${e.name}`);
      return v.type;
    }
    case 'field':
      return field(checker, e, ctx);
    case 'unary': {
      if (e.op === '-' && e.operand.kind === 'number') {
        const t = literal(checker, e.operand, e, true, expected);
        checker.out.typeOf.set(e.operand, t);
        return t;
      }
      const t = checker.expr(e.operand, ctx, e.op === '!' ? machine('bool') : expected);
      const name = t.kind === 'machine' ? t.name : null;
      const p = name === 'int64' || name === 'uint64' ? 'i64' : 'i32';
      let op: string | null = null;
      if (e.op === '!' && name === 'bool') op = 'i32.eqz';
      else if (e.op === '-' && (name === 'int32' || name === 'intptr' || name === 'int64')) op = `${p}.neg`;
      else if (e.op === '-' && name === 'float64') op = 'f64.neg';
      else if (e.op === '~' && (name === 'int32' || name === 'uint32' || name === 'intptr' || name === 'int64' || name === 'uint64')) op = `${p}.not`;
      if (!op) throw new RtqError(e.pos, `${checker.text(e.pos)}: no operator ${e.op} on ${show(t)}${isTagged(t) ? ' (no arithmetic on tagged values)' : ''}`);
      checker.out.ops.set(e, op);
      return t;
    }
    case 'binary':
      return binary(checker, e, ctx, expected);
    case 'call':
      return call(checker, e, ctx, expected);
  }
}

/** a literal (negated when `negate`), typed by what is expected: int32 by default */
function literal(checker: Checker, lit: NumberLit, node: Expr, negate: boolean, expected?: Type): Type {
  const text = `${negate ? '-' : ''}${lit.text}`;
  if (lit.float) {
    if (expected && !isMachine(expected, 'float64') && expected.kind === 'machine' && checker.ranges[expected.name])
      throw new RtqError(lit.pos, `${text} is not an integer, and ${show(expected)} is expected`);
    checker.out.literals.set(node, (negate ? -1 : 1) * Number(lit.text));
    return machine('float64');
  }
  const magnitude = BigInt(lit.text);
  const value = negate ? -magnitude : magnitude;
  if (expected && isMachine(expected, 'float64')) {
    checker.out.literals.set(node, Number(value));
    return expected;
  }
  if (expected && isTagged(expected) && expected.atoms.includes(SMI)) {
    if (value < checker.smiRange[0] || value > checker.smiRange[1]) throw new RtqError(lit.pos, `${text} does not fit in a Smi (31 bits, -2^30 to 2^30 - 1)`);
    checker.out.literals.set(node, Number(value));
    return tagged([SMI], 'Smi');
  }
  const type = expected && expected.kind === 'machine' && checker.ranges[expected.name] ? expected : machine('int32');
  const [lo, hi] = checker.ranges[type.name]!;
  if (value < lo || value > hi) throw new RtqError(lit.pos, `${text} does not fit in ${type.name}`);
  checker.out.literals.set(node, type.name === 'int64' || type.name === 'uint64' ? value : Number(BigInt.asIntN(32, value)));
  return type;
}

function binary(checker: Checker, e: BinaryExpr, ctx: Ctx, expected?: Type): Type {
  const text = checker.text(e.pos);
  if (e.op === '&&' || e.op === '||') {
    for (const side of [e.left, e.right]) {
      const t = checker.expr(side, ctx, machine('bool'));
      if (!isMachine(t, 'bool')) throw new RtqError(side.pos, `${text}: ${checker.text(side.pos)} is ${show(t)}, and ${e.op} takes bools`);
    }
    checker.out.ops.set(e, e.op);
    return machine('bool');
  }
  const isLit = (x: Expr) => x.kind === 'number' || (x.kind === 'unary' && x.op === '-' && x.operand.kind === 'number');
  const hint = COMPARE.has(e.op) ? undefined : expected && expected.kind === 'machine' ? expected : undefined;
  let l: Type;
  let r: Type;
  if (isLit(e.left) && !isLit(e.right)) {
    r = checker.expr(e.right, ctx);
    l = checker.expr(e.left, ctx, r);
  } else {
    l = checker.expr(e.left, ctx, isLit(e.left) ? hint : undefined);
    r = checker.expr(e.right, ctx, l);
  }
  if (isTagged(l) && isTagged(r)) {
    if (e.op !== '==' && e.op !== '!=') throw new RtqError(e.pos, `${text}: no arithmetic on tagged values (${show(l)}); TrySmiAdd and the other Smi macros say what happens on overflow`);
    checker.out.ops.set(e, e.op === '==' ? 'tagged.eq' : 'tagged.ne');
    return machine('bool');
  }
  if (l.kind !== r.kind) throw new RtqError(e.pos, `${text}: ${show(l)} ${e.op} ${show(r)} (${MIX_HINT})`);
  const ln = (l as { name: MachineName }).name;
  const rn = (r as { name: MachineName }).name;
  if (ln !== rn) throw new RtqError(e.pos, `${text}: the operands are ${ln} and ${rn}, and rtq converts nothing implicitly`);
  const op = OPS[ln]?.[e.op];
  if (!op) throw new RtqError(e.pos, `${text}: no operator ${e.op} on ${ln}`);
  checker.out.ops.set(e, op);
  return COMPARE.has(e.op) ? machine('bool') : l;
}

function field(checker: Checker, e: FieldExpr, ctx: Ctx): Type {
  const t = checker.expr(e.object, ctx);
  const what = checker.text(e.object.pos);
  const text = `${what}.${e.name}`;
  if (!isTagged(t)) throw new RtqError(e.pos, `${text}: ${what} is ${show(t)}, which has no fields`);
  const only = t.atoms.length === 1 ? t.atoms[0] : null;
  if (only && only.kind === 'class') {
    const f = findField(only, e.name);
    if (!f) throw new RtqError(e.pos, `${text}: ${only.name} has no field ${e.name}`);
    checker.out.fields.set(e, only);
    return f.type;
  }
  const have = t.atoms.filter(a => a.kind === 'class' && findField(a, e.name)).map(a => (a as ClassType).name);
  throw new RtqError(
    e.pos,
    `${text}: ${what} has type ${show(t)}, and ${show(t)} has no field ${e.name}${have.length ? ` (${have.join(' and ')} ${have.length === 1 ? 'has' : 'have'}; use a typeswitch or Cast<${have[0]}>)` : ''}`,
  );
}

function index(checker: Checker, e: IndexExpr, ctx: Ctx): Type {
  const t = checker.expr(e.field.object, ctx);
  const what = checker.text(e.field.object.pos);
  const only = isTagged(t) && t.atoms.length === 1 ? t.atoms[0] : null;
  const k = only && only.kind === 'class' ? lineage(only).find(x => x.indexed?.name === e.field.name) : undefined;
  if (!k || only?.kind !== 'class') throw new RtqError(e.pos, `${checker.text(e.pos)}: ${what} has type ${show(t)}, which has no indexed field ${e.field.name}`);
  const i = checker.expr(e.index, ctx, machine('int32'));
  if (!isMachine(i, 'int32')) throw new RtqError(e.index.pos, `${checker.text(e.pos)}: the index is ${show(i)}, not int32`);
  checker.out.indexes.set(e, only);
  const et = k.indexed!.type;
  return et.kind === 'machine' && NARROW.has(et.name) ? machine('int32') : et;
}

function newObject(checker: Checker, e: NewExpr, ctx: Ctx): Type {
  const c = checker.out.classes.get(e.class);
  if (!c) throw new RtqError(e.pos, `new ${e.class}: no class ${e.class}`);
  if (c.abstract) throw new RtqError(e.pos, `new ${e.class}: ${e.class} is abstract`);
  const seen = new Set<string>();
  for (const init of e.inits) {
    if (seen.has(init.name)) throw new RtqError(init.pos, `new ${e.class}: ${init.name} is given twice`);
    seen.add(init.name);
    const f = findField(c, init.name);
    if (!f) throw new RtqError(init.pos, `new ${e.class}: ${e.class} has no field ${init.name}${lineage(c).some(x => x.indexed?.name === init.name) ? ' (an indexed field\'s elements are stored one by one)' : ''}`);
    const want = f.type.kind === 'machine' && NARROW.has(f.type.name) ? machine('int32') : f.type;
    const t = checker.expr(init.value, ctx, want);
    if (!isSubtype(t, want)) throw new RtqError(init.value.pos, `new ${e.class}: ${init.name}: ${show(t)} is not ${show(want)}${checker.hint(t, want)}`);
  }
  if (!seen.has('map') && !checker.catalog.maps.has(c.name)) throw new RtqError(e.pos, `new ${e.class}: ${e.class} has more than one map, so give it (map: …)`);
  for (const k of lineage(c)) for (const f of k.fields) if (f.name !== 'map' && !seen.has(f.name)) throw new RtqError(e.pos, `new ${e.class}: the field ${f.name} is not given`);
  checker.out.news.set(e, c);
  return tagged([c], c.name);
}
