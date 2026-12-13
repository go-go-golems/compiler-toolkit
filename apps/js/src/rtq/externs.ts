// externs.ts — the bindings of rtq's `extern macro`s to the library (the rtq document §5). A binding receives the Rt,
// the argument values and one Label per label the declaration names, builds mid in the caller, and returns the result
// (nothing for void). The checker requires a binding for every declaration; the lowering checks that a binding returns
// a value of the declared result's mid type, and trusts the tagged type.
//
// Labels the library distinguishes, an rtq declaration may merge: SmiDiv has one label, NotSmi, for the library's three
// exits (a zero divisor, -0, a quotient that is no Smi), since a Number division takes the float path for all three.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { fieldOffset } from './classes.ts';
import { GC_EXTERNS, writeBarrier } from './gc.ts';
import { LAYOUT } from './heap.ts';
import { WELL_KNOWN_SYMBOLS, wellKnownSymbolName } from './symbols.ts';
import { GLOBAL } from './lib.ts';
import type { Label, Rt } from './lib.ts';

type V = AnyValue;
export type ExternMacro = (rt: Rt, args: V[], labels: Label[]) => V | undefined;

/** the extern macros that may throw a JavaScript exception (besides every transitioning one): after a call of one, the
 * lowering tests for a pending exception (design-doc/01 §5.7.2) */
export const THROWING_EXTERNS: ReadonlySet<string> = new Set(['Throw']);

/** the image objects rtq names by an extern macro of the same name (image.ts and builtins.ts make them) */
export const IMAGE_OBJECTS = ['RuntimeState', 'ObjectPrototype', 'FunctionPrototype', 'StringPrototype', 'NumberPrototype', 'BooleanPrototype', 'GlobalObject', 'ErrorMap', 'TypeErrorMap', 'RangeErrorMap', 'ReferenceErrorMap', 'SyntaxErrorMap', 'URIErrorMap', 'NativeContext',
  // the object model's maps that may change at run time (CTK-JS-004 design-doc/01 §13.1), the root maps of object
  // literals by in-object count, the array prototype
  'ClassConstructorMap', 'ClassMethodMap', 'ClassBuilderFunction', 'ClassAddFunction', 'ClassFinishFunction', 'ClassConstructFunction', 'ClassInitFunction', 'ClassSelfFunction', 'ClassRefFunction',
  'ObjectFunctionMap', 'FunctionMap', 'ArrayMaps', 'StringWrapperMap', 'NumberWrapperMap', 'BooleanWrapperMap', 'LiteralMaps', 'ArrayPrototype', 'ArgumentsMap', 'BoundFunctionMap', 'ErrorPrototype',
  'TextEncoderMap', 'ArrayBufferMap', 'DataViewMap', 'Uint8ArrayMap', 'Uint16ArrayMap', 'Uint32ArrayMap', 'Int32ArrayMap',
  'MappingIteratorMap', 'ArrayIteratorMap', 'StringIteratorMap', 'RegExpMap', 'RegExpPrototype', 'DateMap', 'HasOwnPropertyMap',
  // CTK-JS-011's: symbols, iteration, Map and Set, JSON
  'BigIntPrototype', 'BigIntWrapperMap',
  'SymbolPrototype', 'SymbolWrapperMap', 'SymbolRegistry', 'ArrayPrototypeValuesFunction', 'ArrayIteratorPrototype', 'ArrayIteratorNextFunction', 'FunctionPrototypeHasInstanceFunction',
  'RegExpStringIteratorMap', 'JSMapMap', 'JSSetMap', 'JSWeakMapMap', 'JSWeakSetMap', 'MapIteratorMap', 'SetIteratorMap', 'RegExpConstructorFunction',
  // the tables of the number conversions (numtables.ts, runtime/conversions.rtq)
  'RyuPow5InvSplit', 'RyuPow5Split', 'EiselLemirePow10', 'DecimalLeftCheats', 'DecimalScratch',
  // the buffer of runtime/builtins.rtq's WriteRaw (an iovec and 244 bytes): the abort path writes without allocating
  'AbortScratch',
  // the strings of one code unit below 256 (CTK-JS-007: runtime/strings.rtq StringFromCharCode)
  'SingleCharacterStrings'] as const;
/** runtime/math.rtq's image objects: mathtables.ts registers them (not in IMAGE_OBJECTS, for which builtins.ts
 * registers a provider of its own) */
export const MATH_IMAGE_OBJECTS = ['TwoOverPi', 'NPio2HighWords', 'PiOver2Chunks', 'MathScratch', 'MathRandomState'] as const;

export const EXTERN_MACROS: Readonly<Record<string, ExternMacro>> = {
  // the collector's (CTK-JS-005, gc.ts)
  ...GC_EXTERNS,
  ...Object.fromEntries(IMAGE_OBJECTS.map(n => [n, (rt: Rt) => rt.imageObject(n)])),
  ...Object.fromEntries(MATH_IMAGE_OBJECTS.map(n => [n, (rt: Rt) => rt.imageObject(n)])),
  // the well-known symbols (image.ts makes them)
  ...Object.fromEntries(WELL_KNOWN_SYMBOLS.map(wellKnownSymbolName).map(n => [n, (rt: Rt) => rt.imageObject(n)])),
  // Smis
  SmiTag: (rt, [x]) => rt.smiTag(x),
  SmiUntag: (rt, [s]) => rt.smiUntag(s),
  SmiToFloat64: (rt, [s]) => rt.smiToFloat64(s),
  TrySmiAdd: (rt, [a, b], [overflow]) => rt.trySmiAdd(a, b, overflow),
  TrySmiSub: (rt, [a, b], [overflow]) => rt.trySmiSub(a, b, overflow),
  TrySmiMul: (rt, [a, b], [overflow]) => rt.trySmiMul(a, b, overflow),
  SmiDiv: (rt, [a, b], [notSmi]) => rt.smiDiv(a, b, { zero: notSmi, minusZero: notSmi, notSmi }),
  SmiLessThan: (rt, [a, b]) => rt.compareTagged('lt_s', a, b),
  SmiLessThanOrEqual: (rt, [a, b]) => rt.compareTagged('le_s', a, b),
  SmiGreaterThan: (rt, [a, b]) => rt.compareTagged('gt_s', a, b),
  SmiGreaterThanOrEqual: (rt, [a, b]) => rt.compareTagged('ge_s', a, b),
  // HeapNumbers and Numbers
  AllocateHeapNumber: (rt, [x]) => rt.allocateHeapNumber(x),
  Float64ToNumber: (rt, [x]) => rt.float64ToNumber(x),
  TruncateFloat64ToInt32: (rt, [x]) => rt.float64ToInt32(x),
  ChangeInt32ToFloat64: (rt, [x]) => rt.b['f64.convert_i32_s'](x),
  NumberToInt32: (rt, [n]) => rt.numberToInt32(n),
  ChangeUint32ToFloat64: (rt, [x]) => rt.b['f64.convert_i32_u'](x),
  ChangeInt32ToNumber: (rt, [x]) => rt.numberFromInt32(x),
  SmiMod: (rt, [a, b], [notSmi]) => rt.smiMod(a, b, { zero: notSmi, minusZero: notSmi }),
  // bits
  Signed: (_rt, [x]) => x,
  Unsigned: (_rt, [x]) => x,
  Float64ToBits: (rt, [x]) => rt.b['i64.reinterpret_f64'](x),
  BitsToFloat64: (rt, [x]) => rt.b['f64.reinterpret_i64'](x),
  ChangeInt32ToInt64: (rt, [x]) => rt.b['i64.extend_i32_s'](x),
  ChangeUint32ToUint64: (rt, [x]) => rt.b['i64.extend_i32_u'](x),
  TruncateInt64ToInt32: (rt, [x]) => rt.b['i32.wrap_i64'](x),
  TruncateFloat64ToUint64: (rt, [x]) => rt.b['i64.trunc_sat_f64_u'](x),
  TruncateFloat64ToInt64: (rt, [x]) => rt.b['i64.trunc_sat_f64_s'](x),
  Float64Floor: (rt, [x]) => rt.b['f64.floor'](x),
  // stopping: the reason in the global `abort`, then a trap (lib.ts ABORT)
  Abort: (rt, [reason]) => {
    rt.b['global.set'](reason, { global: GLOBAL.abort });
    // a whole program says why on standard error (runtime/js.rtq's ReportAbort)
    if (rt.module.has('fd_write') && rt.module.has('ReportAbort')) rt.call('ReportAbort', reason);
    return undefined;
  },
  // Oddballs
  UndefinedConstant: rt => rt.oddball('undefined'),
  NullConstant: rt => rt.oddball('null'),
  TrueConstant: rt => rt.oddball('true'),
  FalseConstant: rt => rt.oddball('false'),
  SelectBooleanConstant: (rt, [c]) => rt.booleanFrom(c),
  TheHoleConstant: rt => rt.root('the_hole'),
  ExceptionConstant: rt => rt.root('exception'),
  EmptyStringConstant: rt => rt.root('empty_string'),
  EmptyFixedArrayConstant: rt => rt.root('empty_fixed_array'),
  ObjectMapConstant: rt => rt.root('ObjectMap'),
  NullPrototypeObjectMapConstant: rt => rt.root('NullPrototypeObjectMap'),
  // the object model (CTK-JS-004 design-doc/01 §13.2): an object of a map's instanceSize, its words past the map Smi
  // zero; tagged fields at offsets computed at run time (StoreTaggedField, with CTK-JS-005's write barrier); the roots'
  // maps never change
  AllocateFromMap: (rt, [map]) => {
    const b = rt.b as unknown as Record<string, (...a: unknown[]) => V>;
    const size = rt.loadInt32Field(map, fieldOffset('Map', 'instanceSize', rt.tagging));
    const at = rt.allocate(size);
    rt.store({ addr: at, offset: 0 }, rt.module.tagged, map);
    rt.fillWords(b['i32.add'](at, rt.int32(rt.tagging.fieldSize)), b['i32.add'](at, size), rt.taggedConst(0));
    return rt.tagPointer(at);
  },
  LoadTaggedField: (rt, [o, offset]) => rt.load({ addr: rt.b['i32.add'](rt.address(o), rt.b['i32.sub'](offset, rt.int32(1))), offset: 0 }, rt.module.tagged),
  StoreTaggedField: (rt, [o, offset, v]) => {
    const at = { addr: rt.b['i32.add'](rt.address(o), rt.b['i32.sub'](offset, rt.int32(1))), offset: 0 };
    rt.store(at, rt.module.tagged, v);
    // the one tagged store rtq's lowering does not see: the collector's write barrier (gc.ts)
    writeBarrier(rt, at);
    return undefined;
  },
  TaggedSize: rt => rt.int32(rt.tagging.fieldSize),
  // the byte offset of a FixedArray's first element (runtime/ics.rtq: the handlers of inline caches)
  FixedArrayObjectsOffset: rt => rt.int32(fieldOffset('FixedArray', 'objects', rt.tagging)),
  // whether TK_CHECKS built the runtime: its asserts (runtime/ics.rtq)
  RuntimeChecks: rt => rt.int32(tk.checks() ? 1 : 0),
  IsRootMap: (rt, [map]) => rt.b['i32.lt_u'](rt.address(map), rt.int32(LAYOUT.allocationStart)),
  // the root stack, for calls whose arguments are counted at run time (Function.prototype.apply, bound functions)
  ReserveRootStack: (rt, [n]) => rt.reserveRootsDynamic(n),
  ReleaseRootStack: (rt, [base]) => {
    rt.releaseRoots(base);
    return undefined;
  },
  StoreRootStack: (rt, [base, i, v]) => {
    rt.store({ addr: rt.b['i32.add'](base, rt.b['i32.shl'](i, rt.int32(3))), offset: 0 }, rt.module.tagged, v);
    return undefined;
  },
  // the program: whether it is strict code (sloppy when a module has no program)
  StrictMode: rt => rt.int32(rt.module.strict ? 1 : 0),
  // between int32 and uint32: the same bits
  Uint32: (_rt, [x]) => x,
  Int32: (_rt, [x]) => x,
  // calls of JavaScript functions (design-doc/01 §5.6.4): through the function table, with the uniform signature
  // (a module without an image has no function values, and no table: the call is unreachable, and aborts)
  CallCode: (rt, [code, closure, receiver, newTarget, argc, argv]) =>
    rt.module.image ? rt.b.call_indirect(closure, receiver, newTarget, argc, argv, code, { sig: rt.jsCallType(), table: 0, ty: rt.module.tagged }) : rt.withoutImage(),
  Call0: (rt, [f, r]) => rt.callJS(f, r, []),
  Call1: (rt, [f, r, a]) => rt.callJS(f, r, [a]),
  Call2: (rt, [f, r, a, b]) => rt.callJS(f, r, [a, b]),
  Call3: (rt, [f, r, a, b, c]) => rt.callJS(f, r, [a, b, c]),
  Call4: (rt, [f, r, a, b, c, d]) => rt.callJS(f, r, [a, b, c, d]),
  GetArgument: (rt, [argc, argv, i]) => rt.argument(argc, argv, i),
  // the host (design-doc/01 §5.8): WASI's fd_write when the module imports it, else an abort
  ClockTimeGet: (rt, [id, at]) => (rt.module.has('clock_time_get') ? rt.call('clock_time_get', id, rt.b['i64.const'](1000000n), at) : rt.int32(1)),
  FdWrite: (rt, args) => (rt.module.has('fd_write') ? rt.call('fd_write', ...args) : (rt.withoutImage(), rt.int32(0))),
  FdRead: (rt, args) => rt.module.has('fd_read') ? rt.call('fd_read', ...args) : rt.int32(1),
  ByteArrayStart: (rt, [a]) => rt.b['i32.add'](rt.address(a), rt.int32(fieldOffset('ByteArray', 'bytes') - 1)),
  // exceptions (design-doc/01 §5.7): the value becomes pending; the lowering then goes to the handler or propagates
  Throw: (rt, [v]) => {
    rt.setPending(v);
    return undefined;
  },
  // the number conversions (runtime/conversions.rtq): element i of a ByteArray read as a little-endian uint64 (bytes
  // 8i to 8i + 7), and machine conversions mid has as single ops
  ByteArrayUint64: (rt, [a, i]) => rt.load(rt.element(a, fieldOffset('ByteArray', 'bytes', rt.tagging), i, 8), 'i64'),
  ChangeUint64ToFloat64: (rt, [x]) => rt.b['f64.convert_i64_u'](x),
  ChangeInt64ToFloat64: (rt, [x]) => rt.b['f64.convert_i64_s'](x),
  CountLeadingZeros64: (rt, [x]) => rt.b['i32.wrap_i64'](rt.b['i64.clz'](x)),
  TruncateUint64ToInt32: (rt, [x]) => rt.b['i32.wrap_i64'](x),
  MulHigh64: (rt, [a, b]) => rt.b['i64.mulh_u'](a, b),
  Float64Sqrt: (rt, [x]) => rt.b['f64.sqrt'](x),
  // Math (runtime/math.rtq): ByteArrays as arrays of doubles, int32s and uint64s (element i at byte 8i, 4i, 8i), and the
  // float ops mid has as single ops
  ByteArrayFloat64: (rt, [a, i]) => rt.load(rt.element(a, fieldOffset('ByteArray', 'bytes', rt.tagging), i, 8), 'f64'),
  StoreByteArrayFloat64: (rt, [a, i, v]) => {
    rt.store(rt.element(a, fieldOffset('ByteArray', 'bytes', rt.tagging), i, 8), 'f64', v);
    return undefined;
  },
  ByteArrayInt32: (rt, [a, i]) => rt.load(rt.element(a, fieldOffset('ByteArray', 'bytes', rt.tagging), i, 4), 'i32'),
  StoreByteArrayInt32: (rt, [a, i, v]) => {
    rt.store(rt.element(a, fieldOffset('ByteArray', 'bytes', rt.tagging), i, 4), 'i32', v);
    return undefined;
  },
  StoreByteArrayUint64: (rt, [a, i, v]) => {
    rt.store(rt.element(a, fieldOffset('ByteArray', 'bytes', rt.tagging), i, 8), 'i64', v);
    return undefined;
  },
  Float64Abs: (rt, [x]) => rt.b['f64.abs'](x),
  Float64Ceil: (rt, [x]) => rt.b['f64.ceil'](x),
  Float64Trunc: (rt, [x]) => rt.b['f64.trunc'](x),
  Float64Min: (rt, [x, y]) => rt.b['f64.min'](x, y),
  Float64Max: (rt, [x, y]) => rt.b['f64.max'](x, y),
  Float64RoundToFloat32: (rt, [x]) => rt.b['f64.promote_f32'](rt.b['f32.demote_f64'](x)),
  TruncateFloat64ToInt32Saturated: (rt, [x]) => rt.b['i32.trunc_sat_f64_s'](x),
  CountLeadingZeros32: (rt, [x]) => rt.b['i32.clz'](x),
};
