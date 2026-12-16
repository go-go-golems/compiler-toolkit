// A host-local provenance token, NOT a cross-realm capability. Do not accept
// arbitrary modules from an IPC client. Only trusted service code marks them.
const modules = new WeakMap();
export function markCompiled(v, module) { modules.set(module, v); return module; }
export function requireCompiled(v, module) { if (modules.get(module) !== v)
    throw Error('expected a service-compiled Wasm module for this verified Pulse program'); }
