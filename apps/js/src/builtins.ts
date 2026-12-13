// builtins.ts — the built-in objects of compiled programs (CTK-JS-003 design-doc/01 §5.5), as one table: each object, its
// prototype, and its properties (functions, objects, constants) with their attributes. The image (image.ts) makes them
// the first time anything asks for one of them; CTK-JS-004 and CTK-JS-006 add rows (arrays, Object.*, Math, JSON, …).
//
// A built-in function is a JSFunction of the image whose code is an rtq builtin with the uniform signature
// `(closure, receiver, newTarget, argc, argv) → tagged` (runtime/builtins.rtq), in the function table; its shared
// function info gives `name` and `length`. Built-ins behave as strict functions (their map is the strict function map).

import { ACCESSOR, ATTR, Image, functionNameOfKey, registerImageObject } from './image.ts';
import type { Property } from './image.ts';
import { IMAGE_OBJECTS } from './rtq/externs.ts';
import { ELEMENTS_KIND, MAP_BITS, root } from './rtq/heap.ts';
import { WELL_KNOWN_SYMBOLS, wellKnownSymbolName } from './rtq/symbols.ts';
import { MATH_OBJECT } from './math.ts';

/** the value of a built-in property */
export type BuiltinValue =
  | { fn: string; length: number; name?: string }
  | { object: string }
  | { string: string }
  | { number: number }
  | { oddball: 'undefined' | 'null' | 'true' | 'false' }
  /** an accessor property with a built-in getter (named `get <name>`) and no setter */
  | { getter: string; name: string };

export interface BuiltinProperty {
  key: string;
  value: BuiltinValue;
  /** ATTR bits; methods and constructors' statics are not enumerable (ATTR.dontEnum), as the specification has them */
  attrs?: number;
}

export interface BuiltinObject {
  name: string;
  /** a plain object, the global object, or a function (a constructor: `fn` is its code) */
  kind: 'object' | 'global' | 'function';
  prototype: string | null;
  fn?: { builtin: string; length: number; name: string };
  props: BuiltinProperty[];
}

// Internal function constants, only reachable through the class_builder operation.
const CLASS_BUILTINS = ['ClassBuilder', 'ClassAdd', 'ClassFinish', 'ClassConstruct', 'ClassInit', 'ClassSelf', 'ClassRef'];
const BUFFER_TYPES = ['ArrayBuffer', 'DataView', 'Uint8Array', 'Uint16Array', 'Uint32Array', 'Int32Array'];
const DE = ATTR.dontEnum;
const FROZEN = ATTR.readOnly | ATTR.dontEnum | ATTR.dontDelete;
// a key `@@<name>` is the well-known symbol (image.ts), and a function under it is named `[Symbol.<name>]`
const method = (key: string, builtin: string, length: number): BuiltinProperty => ({ key, value: { fn: builtin, length, name: functionNameOfKey(key) }, attrs: DE });
const constant = (key: string, value: BuiltinValue): BuiltinProperty => ({ key, value, attrs: FROZEN });
const getter = (key: string, builtin: string): BuiltinProperty => ({ key, value: { getter: builtin, name: functionNameOfKey(key) }, attrs: ATTR.dontEnum });
/** a `@@toStringTag` (read-only, not enumerable, configurable) */
const toStringTag = (tag: string): BuiltinProperty => ({ key: '@@toStringTag', value: { string: tag }, attrs: ATTR.readOnly | DE });
/** the kind bit of a dictionary entry's details: an accessor (image.ts Property) */
const ACCESSOR_KIND = 8;

/** an error constructor and its prototype: `name`, `message` = "", and (for Error) toString */
function errorObjects(name: string, parent: string | null): BuiltinObject[] {
  return [
    {
      name: `${name}Constructor`,
      kind: 'function',
      prototype: parent ? `${parent}Constructor` : 'FunctionPrototype',
      fn: { builtin: `${name}Constructor`, length: 1, name },
      props: [constant('prototype', { object: `${name}Prototype` })],
    },
    {
      name: `${name}Prototype`,
      kind: 'object',
      prototype: parent ? `${parent}Prototype` : 'ObjectPrototype',
      props: [
        { key: 'constructor', value: { object: `${name}Constructor` }, attrs: DE },
        { key: 'name', value: { string: name }, attrs: DE },
        { key: 'message', value: { string: '' }, attrs: DE },
        ...(parent ? [] : [method('toString', 'ErrorPrototypeToString', 0)]),
      ],
    },
  ];
}

export const ERROR_NAMES = ['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError'] as const;

/** Array.prototype's methods (runtime/arrays.rtq: ArrayPrototype<Name>) and their lengths */
const ARRAY_PROTOTYPE_METHODS: [string, number][] = [
  ['at', 1],
  ['concat', 1],
  ['entries', 0],
  ['every', 1],
  ['fill', 1],
  ['filter', 1],
  ['find', 1],
  ['findIndex', 1],
  ['findLast', 1],
  ['findLastIndex', 1],
  ['flat', 0],
  ['flatMap', 1],
  ['forEach', 1],
  ['includes', 1],
  ['indexOf', 1],
  ['join', 1],
  ['keys', 0],
  ['lastIndexOf', 1],
  ['map', 1],
  ['pop', 0],
  ['push', 1],
  ['reduce', 1],
  ['reduceRight', 1],
  ['reverse', 0],
  ['shift', 0],
  ['slice', 2],
  ['some', 1],
  ['sort', 1],
  ['splice', 2],
  ['toString', 0],
  ['unshift', 1],
  ['values', 0],
];

/** the built-in objects, by name (the names are those image.ts and rtq's extern macros use) */
export const BUILTIN_OBJECTS: BuiltinObject[] = [
  {
    name: 'GlobalObject',
    kind: 'global',
    prototype: 'ObjectPrototype',
    props: [
      { key: 'globalThis', value: { object: 'GlobalObject' }, attrs: DE },
      constant('undefined', { oddball: 'undefined' }),
      constant('NaN', { number: NaN }),
      constant('Infinity', { number: Infinity }),
      { key: 'console', value: { object: 'Console' }, attrs: DE },
      { key: 'Object', value: { object: 'ObjectConstructor' }, attrs: DE },
      { key: 'Function', value: { object: 'FunctionConstructor' }, attrs: DE },
      { key: 'String', value: { object: 'StringConstructor' }, attrs: DE },
      { key: 'Number', value: { object: 'NumberConstructor' }, attrs: DE },
      { key: 'Boolean', value: { object: 'BooleanConstructor' }, attrs: DE },
      { key: 'Array', value: { object: 'ArrayConstructor' }, attrs: DE },
      { key: 'RegExp', value: { object: 'RegExpConstructor' }, attrs: DE },
      { key: 'TextEncoder', value: { object: 'TextEncoderConstructor' }, attrs: DE },
      ...BUFFER_TYPES.map(key => ({ key, value: { object: key + 'Constructor' }, attrs: DE })),
      { key: 'Date', value: { object: 'DateConstructor' }, attrs: DE },
      { key: 'BigInt', value: { object: 'BigIntConstructor' }, attrs: DE },
      { key: 'Symbol', value: { object: 'SymbolConstructor' }, attrs: DE },
      { key: 'JSON', value: { object: 'JSONObject' }, attrs: DE },
      ...['WeakMap', 'WeakSet'].map(key => ({ key, value: { object: key + 'Constructor' }, attrs: DE })),
      { key: 'Map', value: { object: 'MapConstructor' }, attrs: DE },
      { key: 'Set', value: { object: 'SetConstructor' }, attrs: DE },
      { key: 'Math', value: { object: 'MathObject' }, attrs: DE },
      ...ERROR_NAMES.map(n => ({ key: n, value: { object: `${n}Constructor` }, attrs: DE })),
      method('setTimeout', 'GlobalSetTimeout', 2),
      method('clearTimeout', 'GlobalClearTimeout', 1),
      method('parseInt', 'GlobalParseInt', 2),
      method('parseFloat', 'GlobalParseFloat', 1),
      method('isNaN', 'GlobalIsNaN', 1),
      method('isFinite', 'GlobalIsFinite', 1),
      // CTK-JS-011's (runtime/uri.rtq)
      method('decodeURI', 'GlobalDecodeURI', 1),
      method('decodeURIComponent', 'GlobalDecodeURIComponent', 1),
      method('encodeURI', 'GlobalEncodeURI', 1),
      method('encodeURIComponent', 'GlobalEncodeURIComponent', 1),
    ],
  },
  {
    name: 'Console',
    kind: 'object',
    prototype: 'ObjectPrototype',
    props: [
      { key: 'log', value: { fn: 'ConsoleLog', length: 0, name: 'log' } },
      { key: 'info', value: { fn: 'ConsoleLog', length: 0, name: 'log' } },
      { key: 'debug', value: { fn: 'ConsoleLog', length: 0, name: 'log' } },
      { key: 'error', value: { fn: 'ConsoleError', length: 0, name: 'error' } },
      { key: 'warn', value: { fn: 'ConsoleError', length: 0, name: 'error' } },
    ],
  },
  {
    name: 'ObjectConstructor',
    kind: 'function',
    prototype: 'FunctionPrototype',
    fn: { builtin: 'ObjectConstructor', length: 1, name: 'Object' },
    props: [
      constant('prototype', { object: 'ObjectPrototype' }),
      method('is', 'ObjectIs', 2),
      ...(
        [
          ['assign', 2],
          ['create', 2],
          ['defineProperties', 2],
          ['defineProperty', 3],
          ['entries', 1],
          ['freeze', 1],
          ['fromEntries', 1],
          ['getOwnPropertyDescriptor', 2],
          ['getOwnPropertyDescriptors', 1],
          ['getOwnPropertyNames', 1],
          ['getOwnPropertySymbols', 1],
          ['getPrototypeOf', 1],
          ['setPrototypeOf', 2],
          ['hasOwn', 2],
          ['isExtensible', 1],
          ['isFrozen', 1],
          ['isSealed', 1],
          ['keys', 1],
          ['preventExtensions', 1],
          ['seal', 1],
          ['values', 1],
        ] as const
      ).map(([k, n]) => method(k, `Object${k[0].toUpperCase()}${k.slice(1)}`, n)),
    ],
  },
  {
    name: 'FunctionConstructor',
    kind: 'function',
    prototype: 'FunctionPrototype',
    fn: { builtin: 'FunctionConstructor', length: 1, name: 'Function' },
    props: [constant('prototype', { object: 'FunctionPrototype' })],
  },
  {
    name: 'ObjectPrototype',
    kind: 'object',
    prototype: null,
    props: [
      { key: 'constructor', value: { object: 'ObjectConstructor' }, attrs: DE },
      method('toString', 'ObjectPrototypeToString', 0),
      method('valueOf', 'ObjectPrototypeValueOf', 0),
      method('hasOwnProperty', 'ObjectPrototypeHasOwnProperty', 1),
      method('isPrototypeOf', 'ObjectPrototypeIsPrototypeOf', 1),
      method('propertyIsEnumerable', 'ObjectPrototypePropertyIsEnumerable', 1),
    ],
  },
  {
    name: 'FunctionPrototype',
    kind: 'object',
    prototype: 'ObjectPrototype',
    props: [
      { key: 'constructor', value: { object: 'FunctionConstructor' }, attrs: DE },
      method('apply', 'FunctionPrototypeApply', 2),
      method('bind', 'FunctionPrototypeBind', 1),
      method('call', 'FunctionPrototypeCall', 1),
      method('toString', 'FunctionPrototypeToString', 0),
      { ...method('@@hasInstance', 'FunctionPrototypeHasInstance', 1), attrs: FROZEN },
    ],
  },
  {
    name: 'StringConstructor',
    kind: 'function',
    prototype: 'FunctionPrototype',
    fn: { builtin: 'StringConstructor', length: 1, name: 'String' },
    props: [constant('prototype', { object: 'StringPrototype' }), method('fromCharCode', 'StringFromCharCodeJS', 1), method('fromCodePoint', 'StringFromCodePointJS', 1)],
  },
  {
    name: 'StringPrototype',
    kind: 'object',
    prototype: 'ObjectPrototype',
    props: [
      { key: 'constructor', value: { object: 'StringConstructor' }, attrs: DE },
      ...(
        [
          ['charAt', 1],
          ['charCodeAt', 1],
          ['codePointAt', 1],
          ['at', 1],
          ['indexOf', 1],
          ['lastIndexOf', 1],
          ['includes', 1],
          ['startsWith', 1],
          ['endsWith', 1],
          ['slice', 2],
          ['substring', 2],
          ['substr', 2],
          ['toLowerCase', 0],
          ['toUpperCase', 0],
          ['trim', 0],
          ['trimStart', 0],
          ['trimEnd', 0],
          ['padStart', 1],
          ['padEnd', 1],
          ['repeat', 1],
          ['concat', 1],
          ['split', 2],
          ['match', 1],
          ['matchAll', 1],
          ['replace', 2],
          ['replaceAll', 2],
          ['search', 1],
          ['toString', 0],
          ['valueOf', 0],
        ] as const
      ).map(([k, n]) => method(k, `StringPrototype${k[0].toUpperCase()}${k.slice(1)}`, n)),
      ...['Start', 'End'].map((suffix, i) => ({
        key: i ? 'trimRight' : 'trimLeft', attrs: DE, value: { fn: 'StringPrototypeTrim' + suffix, name: 'trim' + suffix, length: 0 },
      })),
      method('@@iterator', 'StringPrototypeIterator', 0),
    ],
  },
  {
    name: 'NumberConstructor',
    kind: 'function',
    prototype: 'FunctionPrototype',
    fn: { builtin: 'NumberConstructor', length: 1, name: 'Number' },
    props: [
      constant('prototype', { object: 'NumberPrototype' }),
      method('isInteger', 'NumberIsInteger', 1),
      method('isFinite', 'NumberIsFinite', 1),
      method('isNaN', 'NumberIsNaN', 1),
      method('isSafeInteger', 'NumberIsSafeInteger', 1),
      { key: 'parseFloat', value: { fn: 'GlobalParseFloat', length: 1, name: 'parseFloat' }, attrs: DE },
      { key: 'parseInt', value: { fn: 'GlobalParseInt', length: 2, name: 'parseInt' }, attrs: DE },
      constant('MAX_SAFE_INTEGER', { number: Number.MAX_SAFE_INTEGER }),
      constant('MIN_SAFE_INTEGER', { number: Number.MIN_SAFE_INTEGER }),
      constant('MAX_VALUE', { number: Number.MAX_VALUE }),
      constant('MIN_VALUE', { number: Number.MIN_VALUE }),
      constant('EPSILON', { number: Number.EPSILON }),
      constant('POSITIVE_INFINITY', { number: Infinity }),
      constant('NEGATIVE_INFINITY', { number: -Infinity }),
      constant('NaN', { number: NaN }),
    ],
  },
  {
    name: 'NumberPrototype',
    kind: 'object',
    prototype: 'ObjectPrototype',
    props: [{ key: 'constructor', value: { object: 'NumberConstructor' }, attrs: DE }, method('toString', 'NumberPrototypeToString', 1), method('toFixed', 'NumberPrototypeToFixed', 1), method('valueOf', 'NumberPrototypeValueOf', 0)],
  },
  {
    name: 'BooleanConstructor',
    kind: 'function',
    prototype: 'FunctionPrototype',
    fn: { builtin: 'BooleanConstructor', length: 1, name: 'Boolean' },
    props: [constant('prototype', { object: 'BooleanPrototype' })],
  },
  {
    name: 'BooleanPrototype',
    kind: 'object',
    prototype: 'ObjectPrototype',
    props: [{ key: 'constructor', value: { object: 'BooleanConstructor' }, attrs: DE }, method('toString', 'BooleanPrototypeToString', 0), method('valueOf', 'BooleanPrototypeValueOf', 0)],
  },
  {
    name: 'ArrayConstructor',
    kind: 'function',
    prototype: 'FunctionPrototype',
    fn: { builtin: 'ArrayConstructor', length: 1, name: 'Array' },
    props: [constant('prototype', { object: 'ArrayPrototype' }), method('isArray', 'ArrayIsArray', 1), method('of', 'ArrayOf', 0), method('from', 'ArrayFrom', 1)],
  },
  {
    name: 'ArrayPrototype',
    kind: 'object',
    prototype: 'ObjectPrototype',
    props: [
      { key: 'constructor', value: { object: 'ArrayConstructor' }, attrs: DE },
      ...ARRAY_PROTOTYPE_METHODS.map(([k, n]) => method(k, `ArrayPrototype${k[0].toUpperCase()}${k.slice(1)}`, n)),
      // the same function as `values` (CTK-JS-011 design-doc/01 §4.2)
      { key: '@@iterator', value: { fn: 'ArrayPrototypeValues', length: 0, name: 'values' }, attrs: DE },
    ],
  },
  {
    name: 'TextEncoderConstructor', kind: 'function', prototype: 'FunctionPrototype',
    fn: { builtin: 'TextEncoderConstructor', length: 0, name: 'TextEncoder' },
    props: [constant('prototype', { object: 'TextEncoderPrototype' })],
  },
  {
    name: 'TextEncoderPrototype', kind: 'object', prototype: 'ObjectPrototype',
    props: [{ key: 'constructor', value: { object: 'TextEncoderConstructor' }, attrs: DE }, toStringTag('TextEncoder'),
      getter('encoding', 'TextEncoderEncoding'), method('encode', 'TextEncoderEncode', 0)],
  },
  ...BUFFER_TYPES.flatMap((name): BuiltinObject[] => {
    const prototype = name + 'Prototype', ctor = name + 'Constructor';
    const statics = [constant('prototype', { object: prototype })];
    const props: BuiltinProperty[] = [{ key: 'constructor', value: { object: ctor }, attrs: DE }, toStringTag(name)];
    if (name === 'ArrayBuffer') {
      statics.push(method('isView', 'ArrayBufferIsView', 1));
      props.push(getter('byteLength', 'BufferLength'));
    } else {
      props.push(getter('buffer', 'ViewBuffer'), getter('byteLength', 'ViewLength'), getter('byteOffset', 'ViewOffset'));
      if (name === 'DataView') {
        props.push(method('setUint8', 'ViewSet8', 2), method('setUint16', 'ViewSet16', 2),
          method('getFloat64', 'ViewGetFloat64', 1), method('setFloat64', 'ViewSetFloat64', 2),
          method('getBigInt64', 'ViewGetBigInt64', 1), method('setBigInt64', 'ViewSetBigInt64', 2),
          method('getBigUint64', 'ViewGetBigUint64', 1), method('setBigUint64', 'ViewSetBigInt64', 2),
          method('getUint32', 'ViewGet32', 1), method('setUint32', 'ViewSet32', 2),
          method('getInt32', 'ViewGetSigned32', 1), method('setInt32', 'ViewSet32', 2));
      } else {
        const width = constant('BYTES_PER_ELEMENT', { number: Number(name.match(/\d+/)![0]) / 8 });
        statics.push(width, method('from', name + 'From', 1));
        props.push(width, getter('length', 'TypedLength'), method('set', 'TypedSet', 1), method('fill', 'TypedFill', 1),
          method('subarray', 'TypedSubarray', 2), method('slice', 'TypedSlice', 2),
          { key: '@@iterator', value: { fn: 'ArrayPrototypeValues', length: 0, name: 'values' }, attrs: DE });
      }
    }
    return [
      { name: ctor, kind: 'function', prototype: 'FunctionPrototype',
        fn: { builtin: ctor, length: name === 'ArrayBuffer' || name === 'DataView' ? 1 : 3, name }, props: statics },
      { name: prototype, kind: 'object', prototype: 'ObjectPrototype', props },
    ];
  }),
  // the iterators' prototypes (runtime/iterate.rtq)
  { name: 'IteratorPrototype', kind: 'object', prototype: 'ObjectPrototype', props: [method('@@iterator', 'IteratorPrototypeIterator', 0)] },
  { name: 'MappingIteratorPrototype', kind: 'object', prototype: 'IteratorPrototype', props: [
    method('next', 'MappingNext', 1), method('return', 'MappingReturn', 1), method('throw', 'MappingThrow', 1), toStringTag('Generator'),
  ] },
  { name: 'ArrayIteratorPrototype', kind: 'object', prototype: 'IteratorPrototype', props: [method('next', 'ArrayIteratorPrototypeNext', 0), toStringTag('Array Iterator')] },
  { name: 'StringIteratorPrototype', kind: 'object', prototype: 'IteratorPrototype', props: [method('next', 'StringIteratorPrototypeNext', 0), toStringTag('String Iterator')] },
  ...['WeakMap', 'WeakSet'].flatMap((name): BuiltinObject[] => {
    const ctor = name + 'Constructor', prototype = name + 'Prototype';
    return [
      { name: ctor, kind: 'function', prototype: 'FunctionPrototype', fn: { builtin: ctor, length: 0, name },
        props: [constant('prototype', { object: prototype })] },
      { name: prototype, kind: 'object', prototype: 'ObjectPrototype', props: [
        { key: 'constructor', value: { object: ctor }, attrs: DE }, toStringTag(name),
        method('has', name + 'Has', 1), method('delete', name + 'Delete', 1),
        ...(name === 'WeakMap' ? [method('get', 'WeakMapGet', 1), method('set', 'WeakMapSet', 2)] : [method('add', 'WeakSetAdd', 1)]),
      ] },
    ];
  }),
  // CTK-JS-011's Map and Set (runtime/collections.rtq, design-doc/01 §4.3)
  {
    name: 'MapConstructor',
    kind: 'function',
    prototype: 'FunctionPrototype',
    fn: { builtin: 'MapConstructor', length: 0, name: 'Map' },
    props: [constant('prototype', { object: 'MapPrototype' }), getter('@@species', 'RegExpSpecies')],
  },
  {
    name: 'MapPrototype',
    kind: 'object',
    prototype: 'ObjectPrototype',
    props: [
      { key: 'constructor', value: { object: 'MapConstructor' }, attrs: DE },
      method('get', 'MapPrototypeGet', 1),
      method('set', 'MapPrototypeSet', 2),
      method('has', 'MapPrototypeHas', 1),
      method('delete', 'MapPrototypeDelete', 1),
      method('clear', 'MapPrototypeClear', 0),
      method('entries', 'MapPrototypeEntries', 0),
      method('forEach', 'MapPrototypeForEach', 1),
      method('keys', 'MapPrototypeKeys', 0),
      getter('size', 'MapPrototypeSize'),
      method('values', 'MapPrototypeValues', 0),
      toStringTag('Map'),
      { key: '@@iterator', value: { fn: 'MapPrototypeEntries', length: 0, name: 'entries' }, attrs: DE },
    ],
  },
  {
    name: 'SetConstructor',
    kind: 'function',
    prototype: 'FunctionPrototype',
    fn: { builtin: 'SetConstructor', length: 0, name: 'Set' },
    props: [constant('prototype', { object: 'SetPrototype' }), getter('@@species', 'RegExpSpecies')],
  },
  {
    name: 'SetPrototype',
    kind: 'object',
    prototype: 'ObjectPrototype',
    props: [
      { key: 'constructor', value: { object: 'SetConstructor' }, attrs: DE },
      method('has', 'SetPrototypeHas', 1),
      method('add', 'SetPrototypeAdd', 1),
      method('delete', 'SetPrototypeDelete', 1),
      method('clear', 'SetPrototypeClear', 0),
      method('entries', 'SetPrototypeEntries', 0),
      method('forEach', 'SetPrototypeForEach', 1),
      getter('size', 'SetPrototypeSize'),
      method('values', 'SetPrototypeValues', 0),
      { key: 'keys', value: { fn: 'SetPrototypeValues', length: 0, name: 'values' }, attrs: DE },
      toStringTag('Set'),
      { key: '@@iterator', value: { fn: 'SetPrototypeValues', length: 0, name: 'values' }, attrs: DE },
    ],
  },
  { name: 'MapIteratorPrototype', kind: 'object', prototype: 'IteratorPrototype', props: [method('next', 'MapIteratorPrototypeNext', 0), toStringTag('Map Iterator')] },
  { name: 'SetIteratorPrototype', kind: 'object', prototype: 'IteratorPrototype', props: [method('next', 'SetIteratorPrototypeNext', 0), toStringTag('Set Iterator')] },
  // CTK-JS-011's JSON (runtime/json.rtq, design-doc/01 §4.4)
  { name: 'JSONObject', kind: 'object', prototype: 'ObjectPrototype', props: [method('parse', 'JSONParse', 2), method('stringify', 'JSONStringify', 3), toStringTag('JSON')] },
  {
    name: 'BigIntConstructor', kind: 'function', prototype: 'FunctionPrototype',
    fn: { builtin: 'BigIntConstructor', length: 1, name: 'BigInt' },
    props: [constant('prototype', { object: 'BigIntPrototype' }), method('asIntN', 'BigIntAsIntN', 2), method('asUintN', 'BigIntAsUintN', 2)],
  },
  {
    name: 'BigIntPrototype', kind: 'object', prototype: 'ObjectPrototype',
    props: [{ key: 'constructor', value: { object: 'BigIntConstructor' }, attrs: DE }, toStringTag('BigInt'),
      method('toString', 'BigIntPrototypeToString', 0), method('valueOf', 'BigIntPrototypeValueOf', 0)],
  },
  // CTK-JS-011's symbols (runtime/symbols.rtq, design-doc/01 §4.1)
  {
    name: 'SymbolConstructor',
    kind: 'function',
    prototype: 'FunctionPrototype',
    fn: { builtin: 'SymbolConstructor', length: 0, name: 'Symbol' },
    props: [
      constant('prototype', { object: 'SymbolPrototype' }),
      method('for', 'SymbolFor', 1),
      method('keyFor', 'SymbolKeyFor', 1),
      ...WELL_KNOWN_SYMBOLS.map(n => constant(n, { object: wellKnownSymbolName(n) })),
    ],
  },
  {
    name: 'SymbolPrototype',
    kind: 'object',
    prototype: 'ObjectPrototype',
    props: [
      { key: 'constructor', value: { object: 'SymbolConstructor' }, attrs: DE },
      method('toString', 'SymbolPrototypeToString', 0),
      method('valueOf', 'SymbolPrototypeValueOf', 0),
      getter('description', 'SymbolPrototypeDescription'),
      toStringTag('Symbol'),
      { ...method('@@toPrimitive', 'SymbolPrototypeToPrimitive', 1), attrs: ATTR.readOnly | DE },
    ],
  },
  {
    name: 'RegExpConstructor',
    kind: 'function',
    prototype: 'FunctionPrototype',
    fn: { builtin: 'RegExpConstructor', length: 2, name: 'RegExp' },
    props: [constant('prototype', { object: 'RegExpPrototype' }), getter('@@species', 'RegExpSpecies')],
  },
  {
    name: 'RegExpPrototype',
    kind: 'object',
    prototype: 'ObjectPrototype',
    props: [
      { key: 'constructor', value: { object: 'RegExpConstructor' }, attrs: DE },
      method('exec', 'RegExpPrototypeExec', 1),
      getter('dotAll', 'RegExpPrototypeDotAll'),
      getter('flags', 'RegExpPrototypeFlags'),
      getter('global', 'RegExpPrototypeGlobal'),
      getter('hasIndices', 'RegExpPrototypeHasIndices'),
      getter('ignoreCase', 'RegExpPrototypeIgnoreCase'),
      getter('multiline', 'RegExpPrototypeMultiline'),
      getter('source', 'RegExpPrototypeSource'),
      getter('sticky', 'RegExpPrototypeSticky'),
      getter('unicode', 'RegExpPrototypeUnicode'),
      method('toString', 'RegExpPrototypeToString', 0),
      method('test', 'RegExpPrototypeTest', 1),
      getter('unicodeSets', 'RegExpPrototypeUnicodeSets'),
      // CTK-JS-011's (runtime/regexp-methods.rtq)
      method('@@match', 'RegExpPrototypeMatch', 1),
      method('@@matchAll', 'RegExpPrototypeMatchAll', 1),
      method('@@replace', 'RegExpPrototypeReplace', 2),
      method('@@search', 'RegExpPrototypeSearch', 1),
      method('@@split', 'RegExpPrototypeSplit', 2),
    ],
  },
  { name: 'RegExpStringIteratorPrototype', kind: 'object', prototype: 'IteratorPrototype', props: [method('next', 'RegExpStringIteratorPrototypeNext', 0), toStringTag('RegExp String Iterator')] },
  {
    name: 'DateConstructor',
    kind: 'function',
    prototype: 'FunctionPrototype',
    fn: { builtin: 'DateConstructor', length: 7, name: 'Date' },
    props: [constant('prototype', { object: 'DatePrototype' }), method('now', 'DateNow', 0)],
  },
  {
    name: 'DatePrototype',
    kind: 'object',
    prototype: 'ObjectPrototype',
    props: [
      { key: 'constructor', value: { object: 'DateConstructor' }, attrs: DE },
      method('getTime', 'DatePrototypeValueOf', 0),
      method('toISOString', 'DatePrototypeToISOString', 0),
      method('valueOf', 'DatePrototypeValueOf', 0),
    ],
  },
  ...errorObjects('Error', null),
  ...ERROR_NAMES.slice(1).flatMap(n => errorObjects(n, 'Error')),
  MATH_OBJECT,
];

/** the uniform builtins the table names: the rtq builtins a program's function table must hold */
export function builtinFunctionNames(): string[] {
  const names = new Set<string>(CLASS_BUILTINS);
  for (const o of BUILTIN_OBJECTS) {
    if (o.fn) names.add(o.fn.builtin);
    for (const p of o.props) {
      if ('fn' in p.value) names.add(p.value.fn);
      if ('getter' in p.value) names.add(p.value.getter);
    }
  }
  return [...names];
}

/** each built-in function a property holds (a method, a getter, a constructor): the property's key, the builtin, and
 * whether the property is enumerable (whole.ts's pruning: a program reaches such a function only by its key, or by
 * enumerating) */
export function builtinsByKey(): { key: string; builtin: string; enumerable: boolean }[] {
  const constructors = new Map(BUILTIN_OBJECTS.filter(o => o.fn).map(o => [o.name, o.fn!.builtin]));
  const out: { key: string; builtin: string; enumerable: boolean }[] = [];
  for (const o of BUILTIN_OBJECTS)
    for (const p of o.props) {
      const v = p.value;
      const builtin = 'fn' in v ? v.fn : 'getter' in v ? v.getter : 'object' in v ? constructors.get(v.object) : undefined;
      if (builtin !== undefined) out.push({ key: p.key, builtin, enumerable: !((p.attrs ?? 0) & ATTR.dontEnum) });
    }
  return out;
}

/** shared function info flags (base.rtq): strict, built-in (a built-in constructor makes its own object), a built-in
 * that is a constructor */
const SFI_STRICT = 1;
const SFI_BUILTIN = 8;
const SFI_CONSTRUCTOR = 16;

/** the built-in functions' map (a root: a dictionary map; built-ins behave as strict functions) */
const FUNCTION_MAP = 'BuiltinFunctionMap';
/** a built-in function's `length` and `name`: read-only, not enumerable, configurable data properties */
const RO_DE = ATTR.readOnly | ATTR.dontEnum;

/** make every built-in object in an image, once: the objects first (empty), then their properties, which may name each
 * other; each built-in object its own map (CTK-JS-004 design-doc/01 §13.1, §13.6: dictionary maps of the image); the
 * error maps (objects made by an error constructor, or by the runtime's throws); the object model's image maps */
export function installBuiltins(image: Image): void {
  if (image.has('GlobalObject')) return;
  const context = image.name('NativeContext', image.context([]));
  const fns = new Map<string, number>();
  const fnProps = (name: string, length: number): Property[] => [
    { key: 'length', value: image.number(length), attrs: RO_DE },
    { key: 'name', value: image.string(name), attrs: RO_DE },
  ];
  const fn = (builtin: string, length: number, name: string, constructor = false): number => {
    const key = `${builtin}/${name}/${length}`;
    let f = fns.get(key);
    if (f === undefined) {
      const code = image.tableIndex(builtin);
      const sfi = image.sharedFunctionInfo(name, length, SFI_STRICT | SFI_BUILTIN | (constructor ? SFI_CONSTRUCTOR : 0), code);
      fns.set(key, (f = image.jsFunction(root(FUNCTION_MAP), sfi, context, code, fnProps(name, length))));
      image.builtinFunctions.set(f, builtin);
    }
    return f;
  };
  // the objects, without properties (their maps below, when every prototype exists)
  const pending: [BuiltinObject, number][] = [];
  for (const o of BUILTIN_OBJECTS) {
    let t: number;
    if (o.kind === 'function') t = fn(o.fn!.builtin, o.fn!.length, o.fn!.name, true);
    else if (o.kind === 'global') t = image.jsObject('JSGlobalObject', root('JSGlobalObject'));
    else t = image.jsObject('JSObject', root('ObjectMap'));
    image.name(o.name, t);
    pending.push([o, t]);
  }
  const proto = (name: string | null): number => (name === null ? root('null') : image.object(name));
  for (const [o, t] of pending)
    if (o.kind === 'object') image.setMap(t, image.map('JSObject', proto(o.prototype)));
    else if (o.kind === 'function' && o.prototype !== 'FunctionPrototype') image.setMap(t, image.map('JSFunction', proto(o.prototype), MAP_BITS.callable | MAP_BITS.dictionary | MAP_BITS.extensible));
  for (const n of ERROR_NAMES) image.name(`${n}Map`, image.map('JSObject', image.object(`${n}Prototype`)));
  installObjectModelMaps(image);
  // the registry of Symbol.for: a dictionary-mode object with a null prototype (symbols.rtq)
  image.name('SymbolRegistry', image.jsObject('JSObject', root('NullPrototypeObjectMap')));
  // the properties
  const value = (v: BuiltinValue): number => {
    if ('fn' in v) return fn(v.fn, v.length, v.name ?? v.fn);
    if ('object' in v) return image.object(v.object);
    if ('string' in v) return image.string(v.string);
    if ('number' in v) return image.number(v.number);
    if ('getter' in v) return image.accessorPair(fn(v.getter, 0, `get ${v.name}`), root('undefined'));
    return root(v.oddball);
  };
  for (const [o, t] of pending) {
    const props: Property[] = o.props.map(p => ({ key: p.key, value: value(p.value), attrs: (p.attrs ?? 0) | ('getter' in p.value ? ACCESSOR_KIND : 0) }));
    if (image.stdin && o.kind === 'global') props.push({ key: 'readStdin', value: fn('ReadStdin', 0, 'readStdin'), attrs: DE });
    if (o.kind === 'function') props.unshift(...fnProps(o.fn!.name, o.fn!.length));
    if (!props.length) continue;
    image.setProperties(t, o.kind === 'function' ? 'JSFunction' : o.kind === 'global' ? 'JSGlobalObject' : 'JSObject', props);
  }
  // Inherited named loads on this function can use a normal holder IC. Its map is
  // unique (never assign it to a second function) and tracks own dictionary changes.
  const owns = fn('ObjectPrototypeHasOwnProperty', 1, 'hasOwnProperty');
  const ownMap = image.map('JSFunction', image.object('FunctionPrototype'),
    MAP_BITS.callable | MAP_BITS.dictionary | MAP_BITS.extensible | MAP_BITS.prototypeMap);
  image.setMap(owns, image.name('HasOwnPropertyMap', ownMap));
  // the built-in functions the runtime compares with (an unchanged @@hasInstance, array iteration nobody changed)
  image.name('FunctionPrototypeHasInstanceFunction', fn('FunctionPrototypeHasInstance', 1, '[Symbol.hasInstance]'));
  image.name('ArrayPrototypeValuesFunction', fn('ArrayPrototypeValues', 0, 'values'));
  image.name('ArrayIteratorNextFunction', fn('ArrayIteratorPrototypeNext', 0, 'next'));
  for (const builtin of CLASS_BUILTINS) image.name(builtin + 'Function', fn(builtin, 0, builtin));
  image.name('RegExpConstructorFunction', image.object('RegExpConstructor'));
}

/** the maps of the object model that are image objects (CTK-JS-004 design-doc/01 §13.1): the `{}` map (4 in-object
 * slots), the closures' function map (its native accessors length, name and prototype), the array maps by elements
 * kind (the native accessor length; the transitions packed → holey → dictionary), the primitive wrappers' maps, and the
 * cache of object literals' root maps by in-object count */
function installObjectModelMaps(image: Image): void {
  const E = MAP_BITS.extensible;
  // the strings of one code unit below 256, one each (V8's single_character_string_table): StringFromCharCode's
  // (CTK-JS-007)
  image.name('SingleCharacterStrings', image.fixedArray(Array.from({ length: 256 }, (_, c) => image.string(String.fromCharCode(c)))));
  image.name('ObjectFunctionMap', image.map('JSObject', image.object('ObjectPrototype'), E, { inObject: 4 }));
  const functionProps = [
    { key: 'length', attrs: RO_DE, accessor: ACCESSOR.functionLength },
    { key: 'name', attrs: RO_DE, accessor: ACCESSOR.functionName },
  ];
  const functionMap = (prototypeAttrs?: number) => image.map('JSFunction', image.object('FunctionPrototype'),
    MAP_BITS.callable | E | (prototypeAttrs === undefined ? 0 : MAP_BITS.constructor), {
      descriptors: prototypeAttrs === undefined ? functionProps : [
        ...functionProps, { key: 'prototype', attrs: prototypeAttrs, accessor: ACCESSOR.functionPrototype },
      ],
    });
  image.name('FunctionMap', functionMap(ATTR.dontEnum | ATTR.dontDelete));
  image.name('ClassConstructorMap', functionMap(FROZEN));
  image.name('ClassMethodMap', functionMap());
  const arrayMap = (kind: number) =>
    image.map('JSArray', image.object('ArrayPrototype'), E, { kind, descriptors: [{ key: 'length', attrs: ATTR.dontEnum | ATTR.dontDelete, accessor: ACCESSOR.arrayLength }] });
  // an array map per elements kind (CTK-JS-015 design-doc/01 §4.1), each with its transitions to the more general kinds
  // (V8's lattice: Smi, then double, then tagged; packed, then holey; any kind, then dictionary) and a back pointer to
  // the kind it is reached from first
  const K = ELEMENTS_KIND;
  const names: [number, string][] = [
    [K.packedSmi, 'PackedSmiArrayMap'], [K.holeySmi, 'HoleySmiArrayMap'], [K.packed, 'PackedArrayMap'], [K.holey, 'HoleyArrayMap'],
    [K.packedDouble, 'PackedDoubleArrayMap'], [K.holeyDouble, 'HoleyDoubleArrayMap'], [K.dictionary, 'DictionaryArrayMap'],
  ];
  const kindMap = new Map(names.map(([k, n]) => [k, image.name(n, arrayMap(k))]));
  const rank = (k: number): number => (k === K.dictionary ? 3 : k <= K.holeySmi ? 0 : k >= K.packedDouble ? 1 : 2);
  const holeyKind = (k: number): boolean => k !== K.dictionary && (k & 1) === 1;
  const moreGeneral = (from: number, to: number): boolean =>
    from !== to && (to === K.dictionary || (from !== K.dictionary && rank(to) >= rank(from) && (holeyKind(to) || !holeyKind(from))));
  for (const [from] of names) {
    const to = names.filter(([k]) => moreGeneral(from, k));
    if (to.length) image.transitions(kindMap.get(from)!, to.map(([k]) => [smiValue(k), -1, kindMap.get(k)!]));
  }
  // the runtime's ArrayMapOfKind (runtime/elements.rtq): the maps by kind
  image.name('ArrayMaps', image.fixedArray(names.map(([k]) => kindMap.get(k)!)));
  const back: [number, number][] = [[K.holeySmi, K.packedSmi], [K.packed, K.packedSmi], [K.holey, K.holeySmi], [K.packedDouble, K.packedSmi], [K.holeyDouble, K.holeySmi], [K.dictionary, K.holey]];
  for (const [k, from] of back) image.backPointer(kindMap.get(k)!, kindMap.get(from)!);
  image.name(
    'StringWrapperMap',
    image.map('JSPrimitiveWrapper', image.object('StringPrototype'), E, { descriptors: [{ key: 'length', attrs: ATTR.readOnly | ATTR.dontEnum | ATTR.dontDelete, accessor: ACCESSOR.stringWrapperLength }] }),
  );
  image.name('BoundFunctionMap', image.map('JSBoundFunction', image.object('FunctionPrototype'), MAP_BITS.callable | MAP_BITS.dictionary | E));
  // the maps of RegExp (lastIndex its in-object field 0: writable, not enumerable, not configurable), Date and the
  // iterators
  image.name('RegExpMap', image.map('JSRegExp', image.object('RegExpPrototype'), E, { inObject: 1, descriptors: [{ key: 'lastIndex', attrs: ATTR.dontEnum | ATTR.dontDelete, field: 0 }] }));
  image.name('TextEncoderMap', image.map('JSTextEncoder', image.object('TextEncoderPrototype'), E, {}));
  for (const name of BUFFER_TYPES) {
    const type = name === 'ArrayBuffer' ? 'JSArrayBuffer' : name === 'DataView' ? 'JSBufferView' : name === 'Int32Array' ? 'JSInt32Array' : 'JSTypedArray';
    image.name(name + 'Map', image.map(type, image.object(name + 'Prototype'), E, {}));
  }
  image.name('DateMap', image.map('JSDate', image.object('DatePrototype'), E, {}));
  image.name('MappingIteratorMap', image.map('JSMappingIterator', image.object('MappingIteratorPrototype'), E, {}));
  image.name('ArrayIteratorMap', image.map('JSArrayIterator', image.object('ArrayIteratorPrototype'), E, {}));
  image.name('StringIteratorMap', image.map('JSStringIterator', image.object('StringIteratorPrototype'), E, {}));
  image.name('RegExpStringIteratorMap', image.map('JSRegExpStringIterator', image.object('RegExpStringIteratorPrototype'), E, {}));
  image.name('JSWeakMapMap', image.map('JSWeakMap', image.object('WeakMapPrototype'), E, {}));
  image.name('JSWeakSetMap', image.map('JSWeakSet', image.object('WeakSetPrototype'), E, {}));
  image.name('JSMapMap', image.map('JSMap', image.object('MapPrototype'), E, {}));
  image.name('JSSetMap', image.map('JSSet', image.object('SetPrototype'), E, {}));
  image.name('MapIteratorMap', image.map('JSCollectionIterator', image.object('MapIteratorPrototype'), E, {}));
  image.name('SetIteratorMap', image.map('JSCollectionIterator', image.object('SetIteratorPrototype'), E, {}));
  image.name('NumberWrapperMap', image.map('JSPrimitiveWrapper', image.object('NumberPrototype'), E, {}));
  image.name('BooleanWrapperMap', image.map('JSPrimitiveWrapper', image.object('BooleanPrototype'), E, {}));
  image.name('BigIntWrapperMap', image.map('JSPrimitiveWrapper', image.object('BigIntPrototype'), E, {}));
  image.name('SymbolWrapperMap', image.map('JSPrimitiveWrapper', image.object('SymbolPrototype'), E, {}));
  image.name('LiteralMaps', image.fixedArray(new Array(33).fill(root('undefined'))));
  // an unmapped arguments object: `length` its in-object field 0, `@@iterator` field 1 (Array.prototype.values), not
  // enumerable
  image.name(
    'ArgumentsMap',
    image.map('JSArgumentsObject', image.object('ObjectPrototype'), E, { inObject: 2, descriptors: [{ key: 'length', attrs: ATTR.dontEnum, field: 0 }, { key: '@@iterator', attrs: ATTR.dontEnum, field: 1 }] }),
  );
}
const smiValue = (n: number): number => n * 2 ** 32;

for (const name of IMAGE_OBJECTS)
  registerImageObject(name, image => {
    installBuiltins(image);
    return image.object(name);
  });
