// builtins.ts — the built-in objects of compiled programs (CTK-JS-003 design-doc/01 §5.5), as one table: each object, its
// prototype, and its properties (functions, objects, constants) with their attributes. The image (image.ts) makes them
// the first time anything asks for one of them; CTK-JS-004 and CTK-JS-006 add rows (arrays, Object.*, Math, JSON, …).
//
// A built-in function is a JSFunction of the image whose code is an rtq builtin with the uniform signature
// `(closure, receiver, newTarget, argc, argv) → tagged` (runtime/builtins.rtq), in the function table; its shared
// function info gives `name` and `length`. Built-ins behave as strict functions (their map is the strict function map).

import { ATTR, Image, registerImageObject } from './image.ts';
import type { Property } from './image.ts';
import { IMAGE_OBJECTS } from './rtq/externs.ts';
import { MAP_BITS, root } from './rtq/heap.ts';
import { MATH_OBJECT } from './math.ts';

/** the value of a built-in property */
export type BuiltinValue =
  | { fn: string; length: number; name?: string }
  | { object: string }
  | { string: string }
  | { number: number }
  | { oddball: 'undefined' | 'null' | 'true' | 'false' };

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

const DE = ATTR.dontEnum;
const FROZEN = ATTR.readOnly | ATTR.dontEnum | ATTR.dontDelete;
const method = (key: string, builtin: string, length: number): BuiltinProperty => ({ key, value: { fn: builtin, length, name: key }, attrs: DE });
const constant = (key: string, value: BuiltinValue): BuiltinProperty => ({ key, value, attrs: FROZEN });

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

export const ERROR_NAMES = ['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError'] as const;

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
      { key: 'Math', value: { object: 'MathObject' }, attrs: DE },
      ...ERROR_NAMES.map(n => ({ key: n, value: { object: `${n}Constructor` }, attrs: DE })),
      method('parseInt', 'GlobalParseInt', 2),
      method('parseFloat', 'GlobalParseFloat', 1),
      method('isNaN', 'GlobalIsNaN', 1),
      method('isFinite', 'GlobalIsFinite', 1),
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
    props: [constant('prototype', { object: 'ObjectPrototype' }), method('is', 'ObjectIs', 2)],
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
    props: [{ key: 'constructor', value: { object: 'FunctionConstructor' }, attrs: DE }, method('call', 'FunctionPrototypeCall', 1), method('toString', 'FunctionPrototypeToString', 0)],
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
          ['toString', 0],
          ['valueOf', 0],
        ] as const
      ).map(([k, n]) => method(k, `StringPrototype${k[0].toUpperCase()}${k.slice(1)}`, n)),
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
    props: [{ key: 'constructor', value: { object: 'NumberConstructor' }, attrs: DE }, method('toString', 'NumberPrototypeToString', 1), method('valueOf', 'NumberPrototypeValueOf', 0)],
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
  ...errorObjects('Error', null),
  ...ERROR_NAMES.slice(1).flatMap(n => errorObjects(n, 'Error')),
  MATH_OBJECT,
];

/** the uniform builtins the table names: the rtq builtins a program's function table must hold */
export function builtinFunctionNames(): string[] {
  const names = new Set<string>();
  for (const o of BUILTIN_OBJECTS) {
    if (o.fn) names.add(o.fn.builtin);
    for (const p of o.props) if ('fn' in p.value) names.add(p.value.fn);
  }
  return [...names];
}

/** shared function info flags (base.rtq): strict, and built-in (a built-in constructor makes its own object) */
const SFI_STRICT = 1;
const SFI_BUILTIN = 8;

/** the strict function map (built-ins behave as strict functions) */
const FUNCTION_MAP = 'StrictFunctionMap';

/** make every built-in object in an image, once: the objects first (empty), then their properties, which may name each
 * other; the error maps (objects made by an error constructor, or by the runtime's throws) */
export function installBuiltins(image: Image): void {
  if (image.has('GlobalObject')) return;
  const context = image.name('NativeContext', image.context([]));
  const fns = new Map<string, number>();
  const fn = (builtin: string, length: number, name: string): number => {
    const key = `${builtin}/${name}/${length}`;
    let f = fns.get(key);
    if (f === undefined) {
      const code = image.tableIndex(builtin);
      fns.set(key, (f = image.jsFunction(root(FUNCTION_MAP), image.sharedFunctionInfo(name, length, SFI_STRICT | SFI_BUILTIN, code), context, code)));
    }
    return f;
  };
  // the objects, without properties; a prototype that is not made yet is patched below
  const objectMap = (proto: string | null) => (proto === 'ObjectPrototype' ? root('ObjectMap') : proto === null ? root('NullPrototypeObjectMap') : null);
  const pending: [BuiltinObject, number][] = [];
  for (const o of BUILTIN_OBJECTS) {
    let t: number;
    if (o.kind === 'function') t = fn(o.fn!.builtin, o.fn!.length, o.fn!.name);
    else if (o.kind === 'global') t = image.jsObject('JSGlobalObject', root('JSGlobalObject'));
    else t = image.jsObject('JSObject', objectMap(o.prototype) ?? root('ObjectMap'));
    image.name(o.name, t);
    pending.push([o, t]);
  }
  // objects whose prototype is neither Object.prototype nor null (a function's is its map's: Function.prototype),
  // and the error maps
  for (const [o, t] of pending)
    if (o.kind === 'object' && objectMap(o.prototype) === null) image.setMap(t, image.map('JSObject', image.object(o.prototype!)));
    else if (o.kind === 'function' && o.prototype !== 'FunctionPrototype') image.setMap(t, image.map('JSFunction', image.object(o.prototype!), MAP_BITS.callable | MAP_BITS.dictionary | MAP_BITS.extensible));
  for (const n of ['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError']) image.name(`${n}Map`, image.map('JSObject', image.object(`${n}Prototype`)));
  // the properties
  const value = (v: BuiltinValue): number => {
    if ('fn' in v) return fn(v.fn, v.length, v.name ?? v.fn);
    if ('object' in v) return image.object(v.object);
    if ('string' in v) return image.string(v.string);
    if ('number' in v) return image.number(v.number);
    return root(v.oddball);
  };
  for (const [o, t] of pending) {
    if (!o.props.length) continue;
    const props: Property[] = o.props.map(p => ({ key: p.key, value: value(p.value), attrs: p.attrs ?? 0 }));
    image.setProperties(t, o.kind === 'function' ? 'JSFunction' : o.kind === 'global' ? 'JSGlobalObject' : 'JSObject', props);
  }
}

for (const name of IMAGE_OBJECTS)
  registerImageObject(name, image => {
    installBuiltins(image);
    return image.object(name);
  });
