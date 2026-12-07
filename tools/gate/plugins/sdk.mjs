// The public JS grammar. Build-time lambdas construct data; runtime() marks a
// callback for evaluation by the driver. Plugins are trusted repository code.
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const call = (builder, fn) => { if (fn) fn(builder); return builder; };
const list = xs => xs.flat();
export const check = (id, parameters = {}) => ({ op: 'check', id, parameters });
export const param = name => ({ op: 'param', name });
export const runtime = (id, options, fn) => {
  if (typeof options === 'function') { fn = options; options = {}; }
  assert(typeof id === 'string' && id.length && typeof fn === 'function', 'runtime needs an id and function');
  return { op: 'runtime', id, options, fn };
};
export const changed = (paths, options = {}) => ({
  op: 'changed', ...(typeof paths === 'object' && !Array.isArray(paths) ? paths : { paths: [paths].flat(), ...options }),
});
export const all = (...inputs) => ({ op: 'all', inputs });
export const any = (...inputs) => ({ op: 'any', inputs });
export const not = input => ({ op: 'not', input });

export class Selector {
  constructor() { this.data = { op: 'select', filters: [] }; }
  filter(kind, value) { this.data.filters.push({ kind, value }); return this; }
  name(pattern) { return this.filter('name', pattern); }
  tag(tag) { return this.filter('tag', tag); }
  tags(...tags) { tags.forEach(t => this.tag(t)); return this; }
  workspace(workspace) { return this.filter('workspace', workspace); }
  attributeContains(key, value) { return this.filter('attributeContains', { key, value }); }
  affected(options = {}) { return this.filter('affected', options); }
  where(predicate) { return this.filter('where', predicate); }
  includeOptIn() { this.data.includeOptIn = true; return this; }
  engines(...engines) { this.data.engines = engines; return this; }
  orderBy(key, order = 'ascending') { this.data.order = { key, order }; return this; }
  take(count) { this.data.take = count; return this; }
}
export const select = () => new Selector();

class Fragment {
  constructor(kind, name, apply) {
    this.kind = kind; this.name = name; this.apply = apply;
    this.methods = new Map(); this.attributes = new Map();
  }
  method(name, fn) {
    assert(typeof fn === 'function' && !this.methods.has(name), 'duplicate or invalid method ' + name);
    this.methods.set(name, fn); return this;
  }
  attribute(name, configure) {
    const data = {};
    call(new Attribute(data), configure);
    assert(!this.attributes.has(name), 'duplicate attribute ' + name);
    this.attributes.set(name, data); return this;
  }
}
class Attribute {
  constructor(data) { this.data = data; }
  setOf(type) { this.data.type = type; this.data.set = true; return this; }
  default(value) { this.data.default = value; return this; }
  merge(mode) { assert(['union', 'replace'].includes(mode), 'invalid merge mode'); this.data.merge = mode; return this; }
}
export const fragment = Object.fromEntries(
  ['check', 'task', 'plan', 'step', 'area', 'runner'].map(kind => [kind, (name, apply) => new Fragment(kind, name, apply)]),
);
class Builder {
  constructor(kind, data) { this.kind = kind; this.data = data; this.extensions = new Map(); this.schema = new Map(); }
  use(f, options = {}) {
    assert(f instanceof Fragment && f.kind === this.kind, 'fragment incompatible with ' + this.kind);
    if (!this.extensions.has(f.name)) {
      for (const [name, fn] of f.methods) {
        assert(!(name in this), 'fragment method collides: ' + name);
        Object.defineProperty(this, name, { value: (...args) => fn(this, ...args) ?? this });
      }
      for (const [name, schema] of f.attributes) {
        assert(!this.schema.has(name), 'fragment attribute collides: ' + name);
        this.schema.set(name, schema);
        if ('default' in schema && !Object.hasOwn(this.data.attributes ?? {}, name))
          this.attribute(name, structuredClone(schema.default));
      }
      this.extensions.set(f.name, f);
    } else assert(this.extensions.get(f.name) === f, 'different fragments named ' + f.name);
    f.apply?.(this, options); return this;
  }
  description(value) { this.data.description = value; return this; }
  attribute(name, value) {
    const schema = this.schema.get(name);
    if (schema?.set) assert(Array.isArray(value) && value.every(x => typeof x === schema.type), 'invalid attribute ' + name);
    (this.data.attributes ??= Object.create(null))[name] = value; return this;
  }
  addAttribute(name, ...values) {
    const old = this.data.attributes?.[name] ?? [];
    const next = this.schema.get(name)?.merge === 'replace' ? values : [...new Set([...old, ...values])];
    return this.attribute(name, next);
  }
}
class Parameter {
  constructor(data) { this.data = data; }
  string() { this.data.type = 'string'; return this; }
  integer() { this.data.type = 'integer'; return this; }
  boolean() { this.data.type = 'boolean'; return this; }
  enum(...values) { this.data.type = 'enum'; this.data.values = values; return this; }
  default(value) { this.data.default = value; return this; }
  min(value) { this.data.min = value; return this; }
}
class NodeTest {
  constructor(data) { this.data = data; }
  cwd(path) { this.data.cwd = path; return this; }
  files(...paths) { (this.data.files ??= []).push(...list(paths)); return this; }
  names(pattern) { this.data.pattern = pattern; return this; }
  namePattern(pattern) { return this.names(pattern); }
  checksMode(mode) { this.data.mode = mode; return this; }
}
class Expect {
  constructor(data) { this.data = data; }
  minPassed(value) { this.data.min = value; return this; }
  record(key, min = 1) { (this.data.records ??= Object.create(null))[key] = { min }; return this; }
  allSelectedTestsPassed() { this.data.allowFailures = false; return this; }
  noUnexpectedFailures() { return this.allSelectedTestsPassed(); }
  allVariantsCompleted() { return this; } // each variant is a required suite
}
class Check extends Builder {
  constructor(data) { super('check', data); }
  parameter(name, fn) {
    assert(!Object.hasOwn(this.data.parameters, name), 'duplicate parameter ' + name);
    const data = {}; call(new Parameter(data), fn); this.data.parameters[name] = data; return this;
  }
  tags(...tags) { this.data.tags.push(...list(tags)); return this; }
  workspaces(...paths) { this.data.workspaces.push(...list(paths)); return this; }
  legacy(name) { return this.runner('legacy', { name }); }
  nodeTest(fn) { const data = {}; call(new NodeTest(data), fn); return this.runner('node', data); }
  command(argv, { cwd = '.', report = 'exit' } = {}) { return this.runner('command', { argv, cwd, report }); }
  runner(kind, options) { this.data.runner = { kind, options }; return this; }
  environment(key, value) { this.data.env[key] = value; return this; }
  matrix(key, values) { this.data.matrix[key] = values; return this; }
  architectures(...arch) { this.data.arch = list(arch); return this; }
  local() { this.data.hosts = ['laptop']; return this; }
  onHosts(...names) { this.data.hosts = list(names); return this; }
  engine(value) { this.data.engine = value; return this; }
  optIn() { this.data.optIn = true; return this; }
  resources({ jobs = 1, minutes = 0.1, timeout = 5 }) { Object.assign(this.data, { jobs, minutes, timeout }); return this; }
  dataDependencies(...paths) { this.data.data = list(paths); return this; }
  expect(fn) { call(new Expect(this.data.expect), fn); return this; }
}
class Step extends Builder {
  constructor(data) { super('step', data); }
  run(...requests) { this.data.requests.push(...list(requests)); return this; }
  after(id, { on = 'pass' } = {}) { this.data.after.push({ id, on }); return this; }
  local() { this.data.hosts = ['laptop']; return this; }
  onHosts(...names) { this.data.hosts = list(names); return this; }
  diagnostic() { this.data.diagnostic = true; return this; }
  onResult(handler) { this.data.hooks.push(handler); return this; }
}
export class Plan extends Builder {
  constructor(data = { rules: [], steps: [] }) { super('plan', data); }
  require(...requests) { this.data.rules.push({ op: 'require', requests: list(requests) }); return this; }
  recommend(request, options = {}) {
    this.data.rules.push({ op: 'recommend', requests: [request], options }); return this;
  }
  when(condition, fn) {
    const p = call(new Plan(), fn);
    this.data.rules.push({ op: 'when', condition, plan: p.data }); return this;
  }
  mutate(handler) { this.data.rules.push({ op: 'mutate', handler }); return this; }
  budget(value) { this.data.budget = value; return this; }
  local() { this.data.hosts = ['laptop']; return this; }
  onHosts(...names) { this.data.hosts = list(names); return this; }
  step(id, fn) {
    assert(typeof id === 'string' && id && !this.data.steps.some(s => s.id === id), 'duplicate/invalid step ' + id);
    this.data.steps.push(call(new Step({ id, requests: [], after: [], hooks: [] }), fn).data); return this;
  }
}
class Obligation {
  constructor(data) { this.data = data; }
  description(value) { this.data.description = value; return this; }
  due(event) { this.data.due = event; return this; }
  satisfyWith(...requests) { this.data.requests.push(...list(requests)); return this; }
}
class Impact {
  constructor(data) { this.data = data; }
  fromChangedFiles() { this.data.changed = true; return this; }
  fromDeclaredConcerns() { this.data.concerns = true; return this; }
  followAreaDependencies() { this.data.transitive = true; return this; }
  includeAreaVerification() { this.data.verify = true; return this; }
}
class Task extends Builder {
  constructor(data) { super('task', data); }
  scope(...paths) { this.data.scope.push(...list(paths)); return this; }
  concerns(...areas) { this.data.concerns.push(...list(areas)); return this; }
  inferImpact(fn) { call(new Impact(this.data.impact ??= {}), fn); return this; }
  on(event, fn) {
    assert(typeof event === 'string' && event.length, 'event is required');
    const p = new Plan(this.data.events[event] ??= { rules: [], steps: [] });
    call(p, fn); return this;
  }
  obligation(id, fn) {
    assert(!this.data.obligations.some(o => o.id === id), 'duplicate obligation ' + id);
    const data = { id, requests: [] }; call(new Obligation(data), fn);
    assert(data.due && data.requests.length, 'obligation needs due event and checks: ' + id);
    this.data.obligations.push(data); return this;
  }
}
class Runner extends Builder {
  constructor(data) { super('runner', data); }
  parameter(name, fn) {
    assert(!Object.hasOwn(this.data.parameters, name), 'duplicate runner parameter ' + name);
    const data = {}; call(new Parameter(data), fn); this.data.parameters[name] = data; return this;
  }
  execute(handler) {
    assert(handler?.op === 'runtime', 'runner execute needs runtime()');
    this.data.handler = handler; return this;
  }
}
class Area extends Builder {
  constructor(data) { super('area', data); }
  files(...paths) { this.data.files.push(...list(paths)); return this; }
  affects(...areas) { this.data.affects.push(...list(areas)); return this; }
  verify(event, ...requests) { (this.data.events[event] ??= []).push(...list(requests)); return this; }
}
export class Registry {
  constructor() { this.checks = new Map(); this.tasks = new Map(); this.areas = new Map(); this.runners = new Map(); }
  check(id, fn) {
    assert(!this.checks.has(id), 'duplicate check ' + id);
    const data = { id, tags: [], workspaces: [], parameters: Object.create(null), env: Object.create(null), matrix: Object.create(null), expect: {}, attributes: Object.create(null) };
    this.checks.set(id, call(new Check(data), fn).data); return this;
  }
  task(id, fn) {
    assert(!this.tasks.has(id), 'duplicate task ' + id);
    const data = { id, scope: [], concerns: [], events: Object.create(null), obligations: [] };
    this.tasks.set(id, call(new Task(data), fn).data); return this;
  }
  extendTask(id, fn) {
    assert(this.tasks.has(id), 'unknown task ' + id);
    call(new Task(this.tasks.get(id)), fn); return this;
  }
  area(id, fn) {
    assert(!this.areas.has(id), 'duplicate area ' + id);
    const data = { id, files: [], affects: [], events: Object.create(null) };
    this.areas.set(id, call(new Area(data), fn).data); return this;
  }
  runner(id, fn) {
    assert(!this.runners.has(id), 'duplicate runner ' + id);
    const data = { id, parameters: Object.create(null) };
    call(new Runner(data), fn);
    assert(data.handler, 'runner needs execute: ' + id);
    this.runners.set(id, data); return this;
  }
  extendArea(id, fn) {
    assert(this.areas.has(id), 'unknown area ' + id);
    call(new Area(this.areas.get(id)), fn); return this;
  }
}
export const definePlugin = (id, build) => {
  assert(typeof id === 'string' && id && typeof build === 'function', 'plugin needs id and build function');
  return Object.freeze({ schema: 'ctk-gate-plugin/1', id, build });
};
