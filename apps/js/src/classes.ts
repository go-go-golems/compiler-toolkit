// The frontend supplies CTK closures for all user code. Only the property
// descriptors, private storage and construction protocol belong to the host.
type Field = { key: PropertyKey; init?: Function; hidden: boolean; block: boolean };
type Brand = WeakMap<object, object>;
const objectLike = (v: unknown): v is object => v !== null && (typeof v === 'object' || typeof v === 'function');

export function classBuilder(base: any, derived: boolean, name: string) {
  if (derived && base !== null && typeof base !== 'function') throw new TypeError('Invalid class heritage');
  let constructor: Function | undefined;
  const instance: Field[] = [], statics: Field[] = [];
  const privates = new Map<PropertyKey, Brand>();
  const methods: [PropertyKey, PropertyDescriptor, boolean][] = [];

  function initialize(self: object, isStatic: boolean) {
    const install = (key: PropertyKey, descriptor: PropertyDescriptor) => {
      const storage = privates.get(key)!;
      if (storage.has(self)) throw new TypeError('Private member already initialized');
      storage.set(self, Object.defineProperty(Object.create(null), key, descriptor));
    };
    for (const [key, descriptor, stat] of methods) if (stat === isStatic) install(key, descriptor);
    for (const field of isStatic ? statics : instance) {
      const value = field.init?.call(self);
      if (field.block) continue;
      if (field.hidden) install(field.key, { value, writable: true });
      else Object.defineProperty(self, field.key, { value, enumerable: true, writable: true, configurable: true });
    }
  }

  function ctor(this: object, ...args: unknown[]) {
    const target = new.target;
    if (!target) throw new TypeError('Class constructor requires new');
    let receiver: object | undefined;
    const env = {
      target,
      get self() {
        if (!receiver) throw new ReferenceError('Must call super before accessing this');
        return receiver;
      },
      init(...values: unknown[]) {
        const result = Reflect.construct(Object.getPrototypeOf(ctor), values, target);
        if (receiver) throw new ReferenceError('Super constructor already called');
        receiver = result;
        initialize(result, false);
        return result;
      },
    };
    if (!derived) {
      receiver = this;
      initialize(this, false);
    } else if (!constructor) return env.init(...args);
    const result = constructor?.apply(env, args);
    if (objectLike(result)) return result;
    if (derived && result !== undefined) throw new TypeError('Derived constructor returned a primitive');
    return env.self;
  }
  if (derived) {
    Object.setPrototypeOf(ctor.prototype, base === null ? null : base.prototype);
    if (base !== null) Object.setPrototypeOf(ctor, base);
  }
  Object.defineProperty(ctor, 'prototype', { writable: false });
  Object.defineProperty(ctor, 'name', { value: name, configurable: true });

  return {
    ctor,
    add(kind: string, key: PropertyKey, fn: Function | undefined, stat: boolean, hidden: boolean) {
      if (kind === 'constructor') {
        constructor = fn;
        Object.defineProperty(ctor, 'length', { value: fn!.length, configurable: true });
        return;
      }
      if (typeof key !== 'symbol') key = String(key);
      if (hidden && !privates.has(key)) privates.set(key, new WeakMap());
      if (kind === 'field' || kind === 'block') {
        (stat ? statics : instance).push({ key, init: fn, hidden, block: kind === 'block' });
        return;
      }
      // Concise methods are non-constructible. Keep the actual method body in ign.
      const display = (hidden ? '#' : '') + (typeof key === 'symbol' ? '[' + (key.description ?? '') + ']' : key);
      const method = { [display](this: unknown, ...args: unknown[]) { return Reflect.apply(fn!, this, args); } }[display];
      Object.defineProperty(method, 'length', { value: fn!.length, configurable: true });
      const descriptor = kind === 'method' ? { value: method, writable: !hidden } : { [kind]: method };
      if (hidden) {
        const pair = methods.find(m => m[0] === key);
        if (pair) Object.assign(pair[1], descriptor);
        else methods.push([key, descriptor, stat]);
      } else Object.defineProperty(stat ? ctor : ctor.prototype, key, { ...descriptor, configurable: true });
    },
    finish() { initialize(ctor, true); return ctor; },
    has(receiver: object, key: PropertyKey) {
      if (!objectLike(receiver)) throw new TypeError('Expected an object for a private brand check');
      return privates.get(key)!.has(receiver);
    },
    // A reference supports reads, updates and assignments. Calls must receive
    // the original receiver even though lookup starts on a different object.
    ref(receiver: object, key: PropertyKey, hidden: boolean, stat: boolean, call: boolean, optional: boolean) {
      if (optional && receiver == null) return;
      const storage = hidden ? privates.get(key)?.get(receiver) : Object.getPrototypeOf(stat ? ctor : ctor.prototype);
      if (!storage) throw new TypeError('Invalid receiver for ' + String(key));
      return {
        get value() {
          const result = Reflect.get(storage, key, receiver);
          return call && typeof result === 'function' ? Function.prototype.bind.call(result, receiver) : result;
        },
        set value(value: unknown) {
          const target = hidden && 'value' in Object.getOwnPropertyDescriptor(storage, key)! ? storage : receiver;
          if (!Reflect.set(storage, key, value, target)) throw new TypeError('Cannot assign ' + String(key));
        },
      };
    },
  };
}
