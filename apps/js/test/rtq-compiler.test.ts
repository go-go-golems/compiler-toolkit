// rtq-compiler.test.ts — the rtq compiler, phase 2 (the rtq document §8 to §10): the parser on the document's examples,
// the class layouts against heap.ts, runtime/number.rtq against number.ts (the same mid, and the host's results on mid's
// interpreter, WebAssembly and native code), the lowering of variables, loops, macros and labels, provenance, and the
// checker's message for each of the common mistakes.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { compileMid } from '@go-go-golems/ctk-backend';
import { COLD } from '@go-go-golems/ctk-mid';
import { RtqError, RuntimeModule, TAGGINGS, check, compileRtq, fieldsOf, interpreterContext, layout, parse, runtimeSources } from '../src/index.ts';
import type { Tagging } from '../src/index.ts';
import { GRID, NO_NATIVE, SPECS, buildProbeModule, checkAgainstHost, defineLibraryBuiltins, interpreterEngine, nativeEngine, operandLists, randomValues, wasmEngine } from './rtq-harness.ts';
import type { Engine } from './rtq-harness.ts';

const RUNTIME = runtimeSources();
const W = (globalThis as unknown as { WebAssembly: { Module: new (b: Uint8Array) => object; Instance: new (m: object) => { exports: Record<string, unknown> } } }).WebAssembly;

// ---------------------------------------------------------------- the parser on the document's examples
describe('rtq parser', () => {
  test('every example of the rtq document parses', () => {
    const examples: Record<string, string> = {
      // §3: NumberAdd, as the document gives it
      numberAdd: RUNTIME.find(s => s.file === 'number.rtq')!.source,
      // §4: classes, an indexed field among them
      classes: `class HeapObject { map: Map; }
        class Map extends HeapObject { instanceType: int32; }
        class HeapNumber extends HeapObject { value: float64; }
        class String extends HeapObject { length: int32; }
        class OneByteString extends String { chars[length]: uint8; }`,
      // §5: a macro, a generic declaration
      macro: `macro NumberToFloat64(n: Number): float64 {
          typeswitch (n) {
            case (s: Smi): return SmiToFloat64(s);
            case (h: HeapNumber): return h.value;
          }
        }
        macro Cast<T: type>(o: Object): T labels CastError;`,
      // §7: an implicit context and transitioning (the body left out)
      context: `transitioning builtin Add(implicit context: Context)(a: JSAny, b: JSAny): JSAny { return a; }`,
      // §6: a case without a name, deferred paths, loops, otherwise in its three forms
      control: `macro M(x: Object): int32 labels Fail {
          let i: int32 = 0;
          while (i < 10 && !(i == 3)) { i = i + 1; if (i > 5) deferred { break; } else { continue; } }
          typeswitch (x) {
            case (Smi): goto Fail;
            case (HeapObject): {}
          }
          try {
            const y = F(i) otherwise Fail;
            const z = F(i) otherwise goto L(1.5);
            return G(i, Cast<HeapNumber>(x) otherwise return 0);
          } label L(d: float64) deferred {
            return -1;
          }
        }
        extern macro F(int32): int32 labels Bad;
        extern transitioning runtime Print(Object): void;
        type Number = Smi | HeapNumber;`,
    };
    for (const [name, source] of Object.entries(examples)) {
      const f = parse(`${name}.rtq`, source);
      assert.ok(f.decls.length > 0, name);
    }
    const add = parse('number.rtq', examples.numberAdd).decls.find(d => d.kind === 'builtin' && d.name === 'NumberAdd');
    assert.ok(add && add.kind === 'builtin');
    const tryStmt = add.body!.stmts[0];
    assert.equal(tryStmt.kind, 'try');
    if (tryStmt.kind === 'try') assert.deepEqual(tryStmt.labels.map(l => [l.name, l.params.map(p => p.name)]), [['Float64s', ['x', 'y']]]);
    const ctx = parse('c.rtq', examples.context).decls[0];
    assert.ok(ctx.kind === 'builtin' && ctx.transitioning && ctx.sig.implicit[0].name === 'context');
    const generic = parse('m.rtq', examples.macro).decls[1];
    assert.ok(generic.kind === 'macro' && generic.typeParams[0].name === 'T' && generic.body === null);
  });

  test('a < b is a comparison, Cast<T>(x) a call with type arguments', () => {
    const f = parse('t.rtq', 'macro M(a: int32, b: int32): bool { return a < b; } macro N(o: Object): HeapNumber { return Cast<HeapNumber>(o) otherwise return o; }');
    const [m, n] = f.decls;
    assert.ok(m.kind === 'macro' && n.kind === 'macro');
    const r1 = m.body!.stmts[0];
    const r2 = n.body!.stmts[0];
    assert.ok(r1.kind === 'return' && r1.value?.kind === 'binary' && r1.value.op === '<');
    assert.ok(r2.kind === 'return' && r2.value?.kind === 'call' && r2.value.typeArgs.length === 1 && r2.value.otherwise?.kind === 'return');
  });

  test('a syntax error names the position and what was expected', () => {
    assert.throws(() => parse('x.rtq', 'builtin F(a: int32): int32 {\n  return a +;\n}'), { message: "x.rtq:2:13: expected an expression, found ';'" });
    assert.throws(() => parse('x.rtq', 'builtin F(a int32): int32 {}'), { message: "x.rtq:1:13: expected ':' and the type of a, found 'int32'" });
  });
});

// ---------------------------------------------------------------- classes against heap.ts
for (const tagging of Object.values(TAGGINGS))
  test(`${tagging.name} tagging: base.rtq's and number.rtq's classes lay out as heap.ts does`, () => {
    const c = check(RUNTIME.map(s => parse(s.file, s.source)));
    const f = fieldsOf(tagging);
    const at = (cls: string, field: string) => layout(c.classes.get(cls)!, tagging).offsets.get(field);
    assert.equal(at('HeapObject', 'map'), f.map);
    assert.equal(at('Map', 'instanceType'), f.mapInstanceType);
    assert.equal(at('HeapNumber', 'value'), f.heapNumberValue);
    assert.equal(at('Oddball', 'toNumber'), f.oddballToNumber);
    assert.equal(at('Oddball', 'kind'), f.oddballKind);
    assert.equal(layout(c.classes.get('HeapNumber')!, tagging).size, 16);
  });

// ---------------------------------------------------------------- number.rtq against number.ts
/** a function's mid, up to the order of blocks and values and their names: each block as the multiset of its values
 * (each with its operation, its attributes and its operands' operations) and its edges */
function shape(m: RuntimeModule, ir: ReturnType<RuntimeModule['finish']>['ir'], name: string, names: string[]): string[] {
  const fn = ir.fn(name);
  const attrs = (v: AnyValue) =>
    JSON.stringify(v.attrs, (k, x) => (typeof x === 'bigint' ? `${x}n` : k === 'func' ? names[x as number] : x));
  return fn.blocks
    .map(blk => {
      const vals = blk.values().map((v: AnyValue) => {
        const edges = (v.edges ?? []).map((e: { args: AnyValue[] }) => `(${e.args.map(a => a.kind).join(',')})`).join('');
        return `${v.kind}${attrs(v)}[${v.args.map((a: AnyValue) => a.kind).join(',')}]${edges}`;
      });
      return vals.sort().join('; ');
    })
    .sort();
}

for (const tagging of Object.values(TAGGINGS))
  describe(`number.rtq, ${tagging.name} tagging`, () => {
    const rtq = new RuntimeModule(tagging);
    const compiled = compileRtq(RUNTIME, rtq);
    const lib = new RuntimeModule(tagging);
    defineLibraryBuiltins(lib);
    const a = rtq.finish();
    const b = lib.finish();

    test('every builtin of number.rtq verifies, and has the mid number.ts builds', () => {
      a.ir.apply(tk.std.verifySSA);
      const number = ['NumberAdd', 'NumberSubtract', 'NumberMultiply', 'NumberDivide', 'NumberLessThan', 'NumberLessThanOrEqual', 'NumberGreaterThan', 'NumberGreaterThanOrEqual', 'NumberEqual'];
      assert.deepEqual(compiled.filter(n => number.includes(n)), number);
      for (const name of number) assert.deepEqual(shape(rtq, a.ir, name, a.names), shape(lib, b.ir, name, b.names), name);
    });

    const specs = SPECS.filter(s => compiled.includes(s.builtin));
    const built = buildProbeModule(tagging, m => compileRtq(RUNTIME, m), specs);
    const engines: [string, () => Engine, string | false][] = [
      ['interpreter', () => interpreterEngine(built), false],
      ['WebAssembly', () => wasmEngine(built), false],
      ['native', () => nativeEngine(built, `rtq-${tagging.name}`), NO_NATIVE],
    ];
    for (const [name, make, skip] of engines)
      test(`${name}: the compiled builtins agree with the host`, { skip }, () => {
        const engine = make();
        const random = randomValues(7, 800);
        const pairs = Array.from({ length: 400 }, (_, i) => [random[2 * i], random[2 * i + 1]] as [number, number]);
        for (const s of specs) {
          checkAgainstHost(engine, tagging, s, operandLists(s, tagging, GRID));
          checkAgainstHost(engine, tagging, s, operandLists(s, tagging, random, pairs));
        }
      });
  });

// ---------------------------------------------------------------- the lowering of the rest of the core
const BASE = RUNTIME.filter(s => s.file === 'base.rtq' || s.file === 'number.rtq');
const LOOPS = `
// the sum of 0 … n-1, with a while loop, break and continue
builtin SumBelow(n: int32): int32 {
  let s: int32 = 0;
  let i: int32 = 0;
  while (true) {
    if (i >= n) { break; }
    i = i + 1;
    if (i % 3 == 0 && n > 100) { continue; }
    s = s + i - 1;
  }
  return s;
}
// a macro with a label, lowered in place twice; otherwise in its three forms
macro AddTwice(a: Smi, b: Smi): Smi labels Overflow {
  const once = TrySmiAdd(a, b) otherwise Overflow;
  return TrySmiAdd(once, b) otherwise Overflow;
}
builtin AddTwiceOrMinusOne(a: Smi, b: Smi): Smi {
  try {
    return AddTwice(a, b) otherwise goto Failed;
  } label Failed {
    return -1;
  }
}
builtin AddTwiceOrZero(a: Smi, b: Smi): Smi {
  return AddTwice(a, b) otherwise return 0;
}
// the document's macro: a typeswitch in a macro, its value used by the caller
macro NumberToFloat64(n: Number): float64 {
  typeswitch (n) {
    case (s: Smi): return SmiToFloat64(s);
    case (h: HeapNumber): return h.value;
  }
}
builtin Hypot2(a: Number, b: Number): float64 {
  const x = NumberToFloat64(a);
  const y = NumberToFloat64(b);
  return x * x + y * y;
}
// a variable assigned in the arms of an if; || must not divide by zero when hi == lo (the division would trap)
builtin Clamp(x: int32, lo: int32, hi: int32): int32 {
  let r: int32 = x;
  if (x < lo) { r = lo; } else { if (x > hi) { r = hi; } }
  if (hi == lo || r / (hi - lo) >= 0) { return r; }
  return 0 - r;
}
`;

for (const tagging of Object.values(TAGGINGS))
  test(`${tagging.name} tagging: variables, loops, labels and macros lower to verified mid that computes the right values`, () => {
    const m = new RuntimeModule(tagging);
    compileRtq([...BASE, { file: 'loops.rtq', source: LOOPS }], m);
    const { ir, names, module: shell } = m.finish();
    ir.apply(tk.std.verifySSA);
    const ctx = interpreterContext(ir, names);
    const ex = new W.Instance(new W.Module(encode(emitModule(shell, ir).module))).exports as Record<string, (...a: unknown[]) => unknown>;
    const smi = (n: number): number | bigint => (tagging.type === 'i32' ? n * 2 : BigInt(n) << 32n);
    const unsmi = (t: unknown): number => (tagging.type === 'i32' ? (t as number) >> 1 : Number(BigInt.asIntN(64, t as bigint) >> 32n));
    const both = (name: string, args: unknown[]): unknown[] => [ir.run(name, args, ctx)[0], ex[name](...args)];
    const sumBelow = (n: number) => {
      let s = 0;
      for (let i = 0; i < n; ) {
        i++;
        if (i % 3 === 0 && n > 100) continue;
        s += i - 1;
      }
      return s;
    };
    for (const n of [0, 1, 10, 101, 1000]) for (const r of both('SumBelow', [n])) assert.equal(r, sumBelow(n), `SumBelow(${n})`);
    const big = tagging.type === 'i32' ? 2 ** 29 : 2 ** 30;
    for (const [x, y, plain, zero] of [
      [1, 2, 5, 5],
      [-7, 3, -1, -1],
      [big, big, -1, 0],
    ]) {
      for (const r of both('AddTwiceOrMinusOne', [smi(x), smi(y)])) assert.equal(unsmi(r), plain, `AddTwiceOrMinusOne(${x}, ${y})`);
      for (const r of both('AddTwiceOrZero', [smi(x), smi(y)])) assert.equal(unsmi(r), zero, `AddTwiceOrZero(${x}, ${y})`);
    }
    // mid's interpreter returns an f64 as its bits
    const [bits, double] = both('Hypot2', [smi(3), smi(4)]);
    assert.equal(new Float64Array(new BigUint64Array([bits as bigint]).buffer)[0], 25);
    assert.equal(double, 25);
    for (const [x, lo, hi, want] of [
      [5, 0, 10, 5],
      [-3, 0, 10, 0],
      [42, 0, 10, 10],
      [5, 5, 5, 5],
      [-8, -10, -5, 8],
    ])
      for (const r of both('Clamp', [x, lo, hi])) assert.equal(r, want, `Clamp(${x}, ${lo}, ${hi})`);
  });

test('every mid value of a compiled builtin names the rtq line it came from', () => {
  const m = new RuntimeModule(TAGGINGS.i64);
  compileRtq(RUNTIME, m);
  const { ir } = m.finish();
  const add = (ir.fn('NumberAdd').values() as AnyValue[]).find(v => v.kind === 'f64.add')!;
  const trace = String(add.trace());
  const line = RUNTIME.find(s => s.file === 'number.rtq')!.source.split('\n').findIndex(l => l.includes('AllocateHeapNumber(x + y)')) + 1;
  assert.match(trace, new RegExp(`number\\.rtq:${line}:\\d+`));
  assert.match(trace, /return AllocateHeapNumber\(x \+ y\);/);
});

// ---------------------------------------------------------------- the checker's messages
/** the first error the compiler reports for a body (or whole declarations) added to base.rtq and number.rtq */
function errorOf(source: string): string {
  const file = 'mistake.rtq';
  try {
    check([...BASE, { file, source }].map(s => parse(s.file, s.source)));
  } catch (e) {
    if (e instanceof RtqError) return e.message;
    throw e;
  }
  return 'no error';
}
/** a builtin over two Numbers with this body */
const body = (stmts: string, result = 'Number') => `builtin F(a: Number, b: Number): ${result} {\n${stmts}\n}`;

describe('rtq checker: the message for each common mistake', () => {
  test('1. a field of one member of a union, on the union (the document §8)', () => {
    assert.equal(
      errorOf(body('  return AllocateHeapNumber(b.value);')),
      'mistake.rtq:2:29: b.value: b has type Number, and Number has no field value (HeapNumber has; use a typeswitch or Cast<HeapNumber>)',
    );
  });
  test('2. arithmetic on tagged values', () => {
    assert.equal(
      errorOf(body('  return a + b;')),
      'mistake.rtq:2:10: a + b: no arithmetic on tagged values (Number); TrySmiAdd and the other Smi macros say what happens on overflow',
    );
  });
  test('3. a machine value where a tagged one is expected', () => {
    assert.equal(
      errorOf(body('  typeswitch (a) {\n    case (a: Smi): return SmiUntag(a);\n    case (HeapNumber): return a;\n  }')),
      'mistake.rtq:3:27: return SmiUntag(a): int32 is not Number, which F returns (machine values and tagged values do not mix: SmiTag, SmiUntag, SmiToFloat64 and AllocateHeapNumber convert)',
    );
  });
  test('4. operands of two machine types', () => {
    assert.equal(
      errorOf('builtin F(i: int32, x: float64): float64 {\n  return x + i;\n}'),
      'mistake.rtq:2:10: x + i: the operands are float64 and int32, and rtq converts nothing implicitly',
    );
  });
  test('5. a call that can leave through a label, without otherwise', () => {
    assert.equal(
      errorOf(body('  typeswitch (a) {\n    case (a: Smi): typeswitch (b) {\n      case (b: Smi): return TrySmiAdd(a, b);\n      case (HeapNumber): return b;\n    }\n    case (HeapNumber): return a;\n  }')),
      'mistake.rtq:4:29: TrySmiAdd(a, b) can leave through its label Overflow: say where with otherwise',
    );
  });
  test('6. goto a label that is not there', () => {
    assert.equal(
      errorOf(body('  try {\n    goto Float64(1.0, 2.0);\n  } label Float64s(x: float64, y: float64) {\n    return AllocateHeapNumber(x + y);\n  }')),
      'mistake.rtq:3:5: goto Float64: no label Float64 here (labels here: Float64s)',
    );
  });
  test("7. goto with the wrong values for the label's parameters", () => {
    assert.equal(
      errorOf(body('  try {\n    goto Float64s(1.0);\n  } label Float64s(x: float64, y: float64) {\n    return AllocateHeapNumber(x + y);\n  }')),
      'mistake.rtq:3:5: goto Float64s: Float64s takes 2 values (float64, float64), not 1',
    );
  });
  test('8. a typeswitch that leaves a type unmatched', () => {
    assert.equal(
      errorOf(body('  typeswitch (a) {\n    case (a: Smi): return a;\n  }')),
      'mistake.rtq:3:5: typeswitch (a): HeapNumber is not matched (a has type Number, and the last case matches Smi)',
    );
  });
  test('9. a typeswitch case that can never match', () => {
    assert.equal(
      errorOf(body('  typeswitch (a) {\n    case (a: Smi): return a;\n    case (s: Smi): return s;\n    case (HeapNumber): return a;\n  }')),
      'mistake.rtq:4:5: case (Smi) can never match: what is left of a is HeapNumber',
    );
  });
  test('10. a path that reaches the end of a body that returns a value', () => {
    assert.equal(
      errorOf(body('  typeswitch (a) {\n    case (Smi): {}\n    case (HeapNumber): return a;\n  }')),
      'mistake.rtq:1:1: F: the end of its body is reachable, and F returns Number (end every path with return or goto)',
    );
  });
  test('11. an assignment to a const', () => {
    assert.equal(errorOf('builtin F(i: int32): int32 {\n  const j = i;\n  j = j + 1;\n  return j;\n}'), 'mistake.rtq:3:3: j = …: j is a const (declare a variable with let to assign it)');
  });
  test('12. a macro that calls itself', () => {
    assert.equal(
      errorOf('macro Even(n: int32): bool {\n  if (n == 0) { return true; }\n  return Odd(n - 1);\n}\nmacro Odd(n: int32): bool {\n  if (n == 0) { return false; }\n  return Even(n - 1);\n}\nbuiltin F(n: int32): bool { return Even(n); }'),
      'mistake.rtq:7:10: Even calls itself (Even → Odd → Even): a macro is copied into each caller, so it cannot recurse (make one of them a builtin)',
    );
  });
  test('13. a Smi literal out of the 31-bit range', () => {
    assert.equal(errorOf('builtin F(): Smi { return 1073741824; }'), 'mistake.rtq:1:27: 1073741824 does not fit in a Smi (31 bits, -2^30 to 2^30 - 1)');
  });
  test('14. a statement after one that always leaves', () => {
    assert.equal(errorOf('builtin F(i: int32): int32 {\n  return i;\n  return 0;\n}'), 'mistake.rtq:3:3: unreachable: the statement before always leaves');
  });
  test('15. an extern macro without a binding', () => {
    assert.equal(errorOf('extern macro SmiAbs(Smi): Smi;'), 'mistake.rtq:1:1: extern macro SmiAbs has no binding in externs.ts (EXTERN_MACROS)');
  });
  test('16. constructs of later phases name their phase', () => {
    assert.equal(errorOf('extern runtime Print(Object): void;'), 'mistake.rtq:1:1: extern runtime Print: extern runtime functions are module imports, which come in phase 4');
    // a case of one class is one test (its map, or its instance types); a case of two classes would take two
    assert.equal(
      errorOf('class Box extends HeapObject { value: int32; }\nbuiltin F(o: Object): int32 {\n  typeswitch (o) {\n    case (Box | HeapNumber): return 1;\n    case (Object): return 0;\n  }\n}'),
      'mistake.rtq:4:5: case (Box | HeapNumber): telling Box | HeapNumber from Smi | HeapObject takes more than one test (a case of one class, Smi, or every heap object)',
    );
  });
});

describe('deferred', () => {
  /** F(a) = a >= 0 ? a + 1 : a * 3, with the slow region (the label, or the if's body) marked deferred or not */
  const sources = {
    label: (d: string) => `builtin F(a: int32): int32 {
  try {
    if (a >= 0) { return a + 1; }
    goto Slow;
  } label Slow ${d}{
    let b: int32 = a * 3;
    if (b < -9) { b = b + 1; b = b - 1; }
    return b;
  }
}`,
    if: (d: string) => `builtin F(a: int32): int32 {
  if (a < 0) ${d}{
    let b: int32 = a * 3;
    if (b < -9) { b = b + 1; b = b - 1; }
    return b;
  }
  return a + 1;
}`,
  };
  const compile = (src: string) => {
    const m = new RuntimeModule();
    compileRtq([...RUNTIME.filter(s => s.file === 'base.rtq'), { file: 'f.rtq', source: src }], m);
    return m.finish();
  };
  for (const [form, source] of Object.entries(sources))
    test(`a deferred ${form}: its blocks, and only they, are cold; x86-64 lays them out after the hot path's ret`, () => {
      const hot = compile(source(''));
      const cold = compile(source('deferred '));
      assert.equal(hot.ir.fn('F').blocks.filter(b => COLD.has(b)).length, 0);
      const marked = cold.ir.fn('F').blocks.filter(b => COLD.has(b));
      // the region's entry and the blocks of the if inside it; never the entry block, never the fast path's
      assert.ok(marked.length >= 2, `${marked.length} cold blocks`);
      assert.ok(!marked.includes(cold.ir.fn('F').entry));
      const text = (r: ReturnType<typeof compile>) => {
        const asm = compileMid(r.module, r.ir, { target: 'x64' }).asm;
        return asm.split('__ctkw_text_start:')[1].split('__ctkw_text_end')[0];
      };
      const order = (t: string) => ({ lea: t.indexOf('lea eax, [rdi + 1]'), imul: t.search(/imul \w+, \w+, 3/) });
      const h = order(text(hot)), c = order(text(cold));
      assert.ok(h.lea >= 0 && h.imul >= 0 && c.lea >= 0 && c.imul >= 0, JSON.stringify({ h, c }));
      assert.ok(c.lea < c.imul, 'deferred: the fast path comes first');
      if (form === 'label') assert.ok(h.imul < h.lea, 'not deferred: reverse postorder puts the slow region first');
      for (const a of [5, 0, -1, -4, -1000]) {
        const want = a >= 0 ? a + 1 : a * 3;
        assert.equal(cold.ir.run('F', [a])[0], want);
      }
    });
});

