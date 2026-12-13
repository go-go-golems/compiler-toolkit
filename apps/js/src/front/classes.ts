// Normalize class syntax before scope allocation. Synthetic names contain NUL,
// which cannot occur in a JavaScript identifier. Original body offsets survive.
type Node = { type: string; start: number; end: number; [key: string]: any };
type Scope = { builder: Node; state: string; stat: boolean; ctor: boolean; privateNames: Map<string, string> };
const node = (at: Node, type: string, fields: object = {}): Node => ({ start: at.start, end: at.end, type, ...fields });
const id = (at: Node, name: string) => node(at, 'Identifier', { name });
const lit = (at: Node, value: unknown) => node(at, 'Literal', { value });
const prop = (obj: Node, name: string) => node(obj, 'MemberExpression', { object: obj, property: id(obj, name), computed: false });
const call = (callee: Node, args: Node[]) => node(callee, 'CallExpression', { callee, arguments: args });
const declaration = (at: Node, kind: string, name: string, init: Node) => node(at, 'VariableDeclaration', {
  kind, declarations: [node(at, 'VariableDeclarator', { id: id(at, name), init })],
});
const receiver = (at: Node, scope: Scope) => {
  const self = node(at, 'ThisExpression');
  return scope.ctor ? prop(self, 'self') : self;
};

export function lowerClasses(n: Node, scope?: Scope, asCall = false): Node {
  if (n.type === 'ClassDeclaration' || n.type === 'ClassExpression') return lowerClass(n, scope);
  if (scope) {
    const self = node(n, 'ThisExpression');
    if (n.type === 'ThisExpression' && scope.ctor) return prop(self, 'self');
    if (n.type === 'MetaProperty' && n.meta.name === 'new' && scope.ctor) return prop(self, 'target');
    if (n.type === 'CallExpression' && n.callee.type === 'Super') {
      return call(prop(self, 'init'), n.arguments.map((a: Node) => lowerClasses(a, scope)));
    }
    if (n.type === 'BinaryExpression' && n.left.type === 'PrivateIdentifier') {
      const owner = scope.privateNames.get(n.left.name)!;
      return call(prop(id(n, owner), 'has'), [lowerClasses(n.right, scope), lit(n, n.left.name)]);
    }
    if (n.type === 'MemberExpression' && (n.object.type === 'Super' || n.property.type === 'PrivateIdentifier')) {
      if (n.property.type === 'PrivateIdentifier' || !asCall || n.computed) scope.builder.publicMethods = false;
      const hidden = n.property.type === 'PrivateIdentifier';
      const owner = hidden ? scope.privateNames.get(n.property.name)! : scope.state;
      const key = n.computed ? lowerClasses(n.property, scope) : lit(n, n.property.name);
      const recv = hidden ? lowerClasses(n.object, scope) : receiver(n, scope);
      const ref = call(prop(id(n, owner), 'ref'), [recv, key, lit(n, hidden), lit(n, scope.stat), lit(n, asCall), lit(n, !!n.optional)]);
      return { ...prop(ref, 'value'), optional: n.optional };
    }
    if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression') scope = { ...scope, ctor: false };
  }
  for (const key of Object.keys(n)) {
    const v = n[key];
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) if (v[i]?.type) v[i] = lowerClasses(v[i], scope);
    } else if (v?.type) {
      const invoke = (n.type === 'CallExpression' && key === 'callee') || (n.type === 'TaggedTemplateExpression' && key === 'tag');
      n[key] = lowerClasses(v, scope, invoke);
    }
  }
  return n;
}

function lowerClass(n: Node, outer?: Scope): Node {
  const name = n.id?.name ?? n.inferredName ?? '';
  const state = '\0class' + n.start;
  const base = '\0base' + n.start;
  const privateNames = new Map(outer?.privateNames);
  const members: Node[] = n.body.body;
  for (const m of members) if (m.key?.type === 'PrivateIdentifier') privateNames.set(m.key.name, state);
  const className = lit(n, name === '\0default' ? 'default' : name);
  // The standalone runtime implements the existing builder protocol for public methods.
  // Leave richer definitions on the host path, including super assignments and computed references.
  // Creating an async method is independent of compiling its resumable body.
  // Uncompiled bodies still have the normal stopping stub.
  const publicMethods = members.every(m =>
    m.type === 'MethodDefinition' && !m.computed && m.key.type === 'Identifier' && !m.value.generator);
  const builder = node(n, 'ClassBuilder', { publicMethods });
  const build = call(builder, [id(n, base), lit(n, !!n.superClass), className]);
  const body = [declaration(n, 'const', state, build)];
  for (const m of members) {
    const block = m.type === 'StaticBlock';
    const kind = block ? 'block' : m.type === 'PropertyDefinition' ? 'field' : m.kind;
    const stat = block || !!m.static;
    const hidden = m.key?.type === 'PrivateIdentifier';
    const scope = { builder, state, stat, ctor: kind === 'constructor', privateNames };
    const key = m.computed ? lowerClasses(m.key, outer) : lit(m, block ? '' : m.key.name ?? m.key.value);
    let fn: Node;
    if (kind === 'field' || block) {
      const statements = block ? m.body : m.value ? [node(m, 'ReturnStatement', { argument: m.value })] : [];
      fn = node(m, 'FunctionExpression', { address: 'init@' + m.start, params: [], body: node(m, 'BlockStatement', { body: statements }) });
    } else fn = m.value;
    fn.inferredName = (name || '<class>') + (stat ? '.' : '.prototype.') + (hidden ? '#' : '') + (key.value ?? '<computed>');
    fn.body = lowerClasses(fn.body, scope);
    fn.params = fn.params.map((p: Node) => lowerClasses(p, scope));
    body.push(node(m, 'ExpressionStatement', {
      expression: call(prop(id(m, state), 'add'), [lit(m, kind), key, fn, lit(m, stat), lit(m, hidden)]),
    }));
  }
  // add evaluates computed keys while the inner class name is still in its
  // temporal dead zone. finish runs static initializers with the name bound.
  if (n.id) body.push(declaration(n, 'const', name, prop(id(n, state), 'ctor')));
  body.push(node(n, 'ReturnStatement', { argument: call(prop(id(n, state), 'finish'), []) }));
  const factory = node(n, 'ArrowFunctionExpression', {
    classScope: true, address: 'class@' + n.start, params: [id(n, base)], body: node(n, 'BlockStatement', { body }),
  });
  const expression = call(factory, [n.superClass ? lowerClasses(n.superClass, outer) : lit(n, null)]);
  if (!n.id) expression.classNameLiteral = className;
  return n.type === 'ClassDeclaration' ? declaration(n, 'let', name, expression) : expression;
}
