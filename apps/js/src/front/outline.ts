// Bounded initializers for the native compiler, before scope allocation.
// Keep bindings in the original function. Ordinary lexical arrows share this
// and arguments. The scope pass places every newly captured name in a context.
import { children } from './scopes.ts';
import { isProto } from '../literals.ts';

type Node = { type: string; start: number; end: number; [k: string]: any };

// Largest declaration group and object initializer in the two successful
// package controls (React and Acorn). See APPS-009 sources/05-initializers.
const DECLARATIONS = 156;
const PROPERTIES = 77;

function helper(at: Node, body: Node, tag: string): Node {
  const { start, end } = at;
  const callee = { type: 'ArrowFunctionExpression', start, end, address: tag + '@' + start, params: [], body };
  return { type: 'CallExpression', start, end, callee, arguments: [] };
}

// Only data properties with static names. Spreading a temporary object with
// accessors, a prototype setter or a method would change observable semantics.
function splitObject(n: Node): void {
  const props: Node[] = n.properties;
  if (props.length <= PROPERTIES || !props.every(p => p.type === 'Property' && p.kind === 'init' && !p.computed && !p.method && !isProto(p))) return;
  const parts = [];
  for (let i = 0; i < props.length; i += PROPERTIES) {
    const at = props[i];
    const literal = { ...n, properties: props.slice(i, i + PROPERTIES) };
    parts.push({ type: 'SpreadElement', start: at.start, end: at.end, argument: helper(at, literal, 'properties') });
  }
  n.properties = parts;
}

function splitBody(block: Node): void {
  const body: Node[] = block.body;
  if (body.length <= DECLARATIONS) return;
  const hoists = body.filter(s => s.type === 'FunctionDeclaration');
  if (hoists.length <= DECLARATIONS) return;
  const variables: Node[] = [];
  const assignments: Node[] = [];
  const output: Node[] = [];
  let i = 0;
  while (body[i]?.directive) output.push(body[i++]);
  const assign = (id: Node, right?: Node) => {
    const { start, end } = id;
    variables.push({ type: 'VariableDeclarator', start, end, id, init: null });
    if (right) assignments.push({ type: 'ExpressionStatement', start, end,
      expression: { type: 'AssignmentExpression', operator: '=', start, end, left: { ...id }, right } });
  };
  const flush = () => {
    for (let j = 0; j < assignments.length; j += DECLARATIONS) {
      const at = assignments[j];
      const part = { type: 'BlockStatement', start: at.start, end: at.end, body: assignments.slice(j, j + DECLARATIONS) };
      output.push({ ...at, expression: helper(at, part, 'initialize') });
    }
    assignments.length = 0;
  };
  // Function declarations run before ordinary statements. Leave each
  // anonymous expression's name inference to assignment, so a recursive
  // reference still reads the mutable outer binding.
  for (const f of hoists) assign(f.id, { ...f, type: 'FunctionExpression', id: null });
  flush();
  for (; i < body.length; i++) {
    const s = body[i];
    if (s.type === 'FunctionDeclaration') continue;
    if (s.type === 'VariableDeclaration' && s.kind === 'var' && s.declarations.every((d: Node) => d.id.type === 'Identifier')) {
      for (const d of s.declarations) assign(d.id, d.init);
    } else {
      flush();
      output.push(s);
    }
  }
  flush();
  // A bare var declaration has no runtime effect. Its binding is hoisted
  // regardless of the position in the original body.
  output.push({ type: 'VariableDeclaration', start: block.start, end: block.end, kind: 'var', declarations: variables });
  block.body = output;
}

/** Only outline synchronous functions. An await or yield cannot cross a new
 * function boundary. Leave the script and class fields in their own scopes. */
export function outlineInitializers(ast: Node): Node {
  function visit(n: Node, enabled: boolean): void {
    const fn = n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression';
    if (fn) enabled = !n.async && !n.generator;
    if (n.type === 'ClassBody') enabled = false;
    for (const child of children(n)) visit(child, enabled);
    if (!enabled) return;
    if (fn && n.body.type === 'BlockStatement') splitBody(n.body);
    if (n.type === 'ObjectExpression') splitObject(n);
  }
  visit(ast, false);
  return ast;
}
