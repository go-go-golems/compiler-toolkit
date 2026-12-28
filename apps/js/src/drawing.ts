// A source-site compiler for the trusted Noise catalog. Branches, loops and
// callbacks remain JS. The only result we share is a read-only pen input.
import { parse } from 'acorn';
import { tk } from '@go-go-golems/compiler-toolkit';
import { analyze, boundIdentifiers, children } from './front/scopes.ts';
import type { Variable } from './front/scopes.ts';

type Node = Parameters<typeof children>[0];
const groups = new Set(['HEADS', 'BODIES', 'LEGS', 'JOINTS', 'SCENES']);
const fixed = new Set(['ln', 'sp', 'el', 'rr', 'mir', 'sym', 'rot', 'sin',
  'cos', 'PI', 'TAU', 'pow', 'abs', 'max', 'min', 'floor', 'hypot', 'h', 'lerp', 'clamp']);

export interface DrawingSite {
  id: string;
  line: number;
  column: number;
  method: string;
  args: string[];
  guards: string[];
  pen: string[];
  geometry: string[];
  paint: string[];
  control: string[];
  reuse: 'static' | 'level' | 'none';
}

interface Edit { start: number; end: number; text: string }
interface Plan { sites: DrawingSite[]; edits: Edit[] }

function plan(source: string): Plan {
  const tree = parse(source, { ecmaVersion: 2022, locations: true });
  const { refs, scopeOf } = analyze(tree);
  const wrapper = children(tree)[0].expression.callee;
  const outer = scopeOf.get(wrapper)!;
  const sites: DrawingSite[] = [], edits: Edit[] = [];
  const text = (n: Node) => source.slice(n.start, n.end);

  function program(group: string, name: string, fn: Node) {
    const scope = scopeOf.get(fn)!;
    const init = new Map<Variable, Node>();
    const calls = new Map<Node, Node[][]>();
    const pushes = new Map<Variable, Node[]>();
    const penBinding = scope.vars.get('p');
    const scene = group === 'SCENES';
    let ordinal = 0;

    function collect(n: Node, owner = scope) {
      owner = scopeOf.get(n) ?? owner;
      if (n.type === 'VariableDeclarator' && n.init) {
        for (const id of boundIdentifiers(n.id)) {
          const v = owner.vars.get(id.name);
          if (v) init.set(v, n.init);
        }
      }
      // A local helper can hide dependencies in a different part of the
      // source. Include the arguments at every call site conservatively.
      if (n.type === 'CallExpression' && n.callee.type === 'Identifier') {
        const v = refs.get(n.callee), helper = v && init.get(v);
        if (helper?.type === 'ArrowFunctionExpression') {
          calls.set(helper, [...(calls.get(helper) ?? []), n.arguments]);
        }
      }
      if (n.type === 'CallExpression' && n.callee.property?.name === 'push') {
        const v = refs.get(n.callee.object);
        if (v) pushes.set(v, [...(pushes.get(v) ?? []), ...n.arguments]);
      }
      for (const c of children(n)) collect(c, owner);
    }
    collect(fn.body);

    // Follow definitions by identity. An opaque input forbids reuse even
    // where the listing can identify some of its individual dependencies.
    function inputs(nodes: Node[], ...extra: string[]) {
      const deps = new Set(extra), seen = new Set<Variable>();
      function read(n: Node) {
        if (n.type === 'Identifier') {
          if (!refs.has(n)) return;
          const v = refs.get(n);
          if (!v) { deps.add('opaque'); return; }
          if (v.scope === outer && fixed.has(v.name)) return;
          if (seen.has(v)) return;
          seen.add(v);
          if (v.kind === 'param') {
            if (v.scope === scope) {
              const field = scene ? v.name : ['pen', 'level', 'time', 'gap'][v.param];
              deps.add(field ?? 'opaque');
            } else {
              deps.add('opaque');
              for (const args of calls.get(v.scope.node) ?? []) {
                if (args[v.param]) read(args[v.param]);
              }
            }
          } else {
            if (v.scope.kind === 'for' || v.scope.kind === 'each') deps.add('iteration');
            if (v.assigned && v.scope.kind !== 'for') deps.add('opaque');
            const expr = init.get(v);
            if (expr) read(expr);
            else deps.add('opaque');
            if (pushes.has(v)) {
              deps.add('opaque');
              pushes.get(v)!.forEach(read);
            }
          }
          return;
        }
        if (n.type === 'MemberExpression' && !n.computed &&
            penBinding && refs.get(n.object) === penBinding) {
          deps.add(n.property.name === 'lv' ? 'delayedLevel' : n.property.name);
          return;
        }
        if (n.type === 'CallExpression') {
          const v = refs.get(n.callee);
          if (!(v?.scope === outer && fixed.has(v.name))) deps.add('opaque');
        }
        for (const c of children(n)) read(c);
      }
      nodes.forEach(read);
      return [...deps].sort();
    }

    // Only share the catalog's literal ln samplers and translations of
    // those samples. Resolve both the helper and the captured offset.
    function reuse(shape: Node, owner: Variable['scope']): DrawingSite['reuse'] {
      const line = (n: Node) => n?.type === 'CallExpression' &&
        refs.get(n.callee) === outer.vars.get('ln') && outer.vars.has('ln') &&
        n.arguments.length === 4 && n.arguments.every((a: Node) =>
          a.type === 'Literal' && typeof a.value === 'number');
      if (line(shape)) return 'static';
      // Require a direct call in the same scope as the definition so the
      // key expression cannot refer to a shadowed binding at the use site.
      if (owner !== scope || shape?.type !== 'CallExpression' ||
          shape.arguments.length !== 1 || !line(shape.arguments[0])) return 'none';
      const d = refs.get(shape.callee);
      const mapper = d && init.get(d);
      const y = scope.vars.get('y'), offset = y && init.get(y);
      if (d?.kind !== 'const' || d.scope !== scope || !mapper ||
          mapper.type !== 'ArrowFunctionExpression' || mapper.async ||
          y?.kind !== 'const' || offset?.type !== 'BinaryExpression' ||
          offset.operator !== '*' || offset.right.value !== 13 ||
          refs.get(offset.left)?.param !== 1 || refs.get(offset.left)?.assigned ||
          scopeOf.get(mapper)?.parent !== scope) return 'none';
      // c => c.map(([a,b]) => [a,b+y]). Keep arbitrary expressions opaque.
      const map = mapper.body;
      if (map.type !== 'CallExpression' || map.callee.computed ||
          map.callee.property?.name !== 'map' || map.arguments.length !== 1 ||
          mapper.params.length !== 1 || refs.get(map.callee.object)?.param !== 0 ||
          refs.get(map.callee.object)?.scope.node !== mapper) return 'none';
      const cb = map.arguments[0], pair = cb.params?.[0];
      if (cb.type !== 'ArrowFunctionExpression' || cb.async || cb.params.length !== 1 ||
          pair.type !== 'ArrayPattern' || pair.elements.length !== 2 ||
          cb.body.type !== 'ArrayExpression' || cb.body.elements.length !== 2) return 'none';
      const [x, sum] = cb.body.elements;
      const vars = scopeOf.get(cb)!.vars;
      return x && sum?.operator === '+' && refs.get(sum.right) === y &&
        pair.elements.every((p: Node) => p?.type === 'Identifier') &&
        refs.get(x) === vars.get(pair.elements[0].name) &&
        refs.get(sum.left) === vars.get(pair.elements[1].name) ? 'level' : 'none';
    }

    function record(n: Node, guards: Node[], owner: Variable['scope']) {
      const { object, property } = n.callee;
      const method = property.name;
      const pen = !scene && penBinding && refs.get(object) === penBinding && ['s', 'l', 'd'].includes(method);
      if (!pen && !(scene && ['p', 'cx', 'g', 'line', 'fill'].includes(object.name))) return;
      const a = n.arguments;
      const points = method === 'd' ? a.slice(0, 3) : a.slice(0, 1);
      const width = method === 's' ? a[2] : method === 'l' ? a[1] : null;
      const ink = method === 's' ? [a[1], a[3]] : [a[method === 'l' ? 2 : 3]];
      const mode = pen && method !== 'd' ? reuse(a[0], owner) : 'none';
      const index = sites.length;
      sites.push({
        id: group + '/' + name + '/' + ordinal++,
        line: n.loc.start.line, column: n.loc.start.column + 1, method,
        args: a.map(text), guards: guards.map(text),
        pen: pen ? ['placement', 'scale', ...(method === 'd' ? [] :
          ['level', 'now', 'still', 'stroke', 'tolerance'])] : ['opaque'],
        geometry: pen ? inputs([...(mode === 'none' ? points : []),
          ...(width ? [width] : [])], ...(mode === 'level' ? ['level'] : [])) : inputs(a, 'opaque'),
        paint: pen ? inputs(ink.filter(Boolean), 'palette') : ['opaque'],
        control: inputs(guards, ...(scene || owner.fn !== scope.fn ? ['opaque'] : [])),
        reuse: mode,
      });
      // Replace only the property access. JS still supplies the receiver,
      // evaluates each argument in place and skips inactive branches.
      edits.push({ start: object.end, end: property.end, text: '[$ops[' + index + ']]' });
      if (mode !== 'none') {
        const shape = a[0];
        const key = mode === 'static' ? 'null' : 'y';
        edits.push({ start: shape.start, end: shape.end,
          text: '$reuse(' + index + ',' + key + ',()=>(' + text(shape) + '))' });
      }
    }
    function walk(n: Node, guards: Node[], owner = scope) {
      owner = scopeOf.get(n) ?? owner;
      if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' &&
          !n.callee.computed) record(n, guards, owner);
      const guard = n.test ?? (n.type === 'ForOfStatement' ? n.right :
        n.type === 'LogicalExpression' ? n.left : undefined);
      for (const c of children(n)) walk(c, guard && c !== guard ? [...guards, guard] : guards, owner);
    }
    walk(fn.body, []);
  }

  for (const stmt of wrapper.body.body) {
    if (stmt.id?.name === 'radioScale') program('HELPERS', stmt.id.name, stmt);
    for (const decl of stmt.declarations ?? []) {
      if (!groups.has(decl.id.name)) continue;
      for (const p of decl.init.properties) program(decl.id.name, p.key.name, p.value);
    }
  }
  const at = wrapper.body.body[0].directive ? wrapper.body.body[0].end : wrapper.body.start + 1;
  edits.push({ start: at, end: at, text: `
  const $ops = ${JSON.stringify(sites.map(s => s.method))};
  const $cache = [];
  function $reuse(i, key, build) {
    const last = $cache[i];
    if (last && Object.is(last.key, key)) return last.value;
    const value = build();
    $cache[i] = {key, value};
    return value;
  }
  ` });
  return { sites, edits };
}

function emit(source: string, edits: Edit[]) {
  let last = 0, js = '';
  for (const e of [...edits].sort((a, b) => a.start - b.start)) {
    js += source.slice(last, e.start) + e.text;
    last = e.end;
  }
  return js + source.slice(last);
}

export function drawing(source: string) {
  const graph = tk.graph('drawing').doc({ summary: 'Inspect or compile trusted Noise catalog source.' })
    .node('source', () => source)
    .node('plan', ['source'], plan)
    .node('sites', ['plan'], (p: Plan) => structuredClone(p.sites))
    .node('javascript', ['source', 'plan'], (s: string, p: Plan) => emit(s, p.edits));
  graph.stages().get('sites').output('Drawing sites').doc(({ fn }) => ({
    summary: 'Ordered pen sites' + (fn ? ' for ' + fn : ''),
  }));
  graph.stages().get('javascript').output('Executable catalog')
    .doc({ summary: 'The generated catalog with reusable line samples.' });
  return graph;
}
