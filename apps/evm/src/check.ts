import { builtins } from './builtins.ts';
import { fail, literal, stringName, type Block, type Data, type Expr, type FunctionDecl, type Token, type YulObject } from './parse.ts';

export type ObjectTree<T> = { at: string; name: string; code: T; parts: (ObjectTree<T> | Data)[] };

export type Checked = {
  body: Block;
  functions: Map<string, FunctionDecl>;
  calls: Map<Token, string>;
  variables: Map<Token, number>;
  words: Map<Token, bigint>;
  references: Map<Token, string>;
};

const special = new Set(['dataoffset', 'datasize', 'memoryguard', 'loadimmutable', 'setimmutable', 'linkersymbol']);
// Stack manipulation and computed jumps have no source-level function.
const machineOnly = /^(pc|jump|jumpi|jumpdest|push([0-9]|[12][0-9]|3[0-2])|(dup|swap)([1-9]|1[0-6]))$/;
type Context = { fn?: FunctionDecl; loop?: boolean; init?: boolean };
type Binding = { id: number; owner?: FunctionDecl } | { key: string; fn: FunctionDecl };
type Scope = Map<string, Binding>;

export function check(object: YulObject): ObjectTree<Checked> {
  const { name, at, code: body } = object;
  const parts = object.parts.map(part => 'bytes' in part ? part : check(part));
  const names = new Set([name]);
  const paths = new Set<string>();
  function addPaths(part: ObjectTree<Checked> | Data, prefix: string) {
    if (part.name.includes('.')) return;
    const path = prefix + part.name;
    paths.add(path);
    if ('code' in part) for (const child of part.parts) addPaths(child, path + '.');
  }
  for (const part of parts) {
    if (names.has(part.name)) fail(part.at, 'duplicate object or data name ' + part.name);
    names.add(part.name);
    addPaths(part, '');
  }
  const functions = new Map<string, FunctionDecl>(), calls = new Map<Token, string>();
  const variables = new Map<Token, number>(), words = new Map<Token, bigint>(), references = new Map<Token, string>();
  let nextVariable = 0;

  function declare(scope: Scope, t: Token, binding: Binding) {
    if (scope.has(t.text)) fail(t.at, 'duplicate declaration or shadowing of ' + t.text);
    if (builtins.has(t.text) || special.has(t.text) || machineOnly.test(t.text) || t.text.startsWith('verbatim'))
      fail(t.at, 'reserved builtin name ' + t.text);
    scope.set(t.text, binding);
    if ('id' in binding) variables.set(t, binding.id);
  }
  function variable(scope: Scope, ctx: Context, t: Token) {
    const binding = scope.get(t.text);
    if (!binding || !('id' in binding)) fail(t.at, 'unknown variable ' + t.text);
    if (ctx.fn !== binding.owner) fail(t.at, 'function cannot capture ' + t.text);
    variables.set(t, binding.id);
  }
  function expr(scope: Scope, ctx: Context, e: Expr, expected = 1) {
    const { token: t } = e;
    let results = 1;
    if (e.kind === 'literal') words.set(t, literal(t));
    else if (e.kind === 'read') variable(scope, ctx, t);
    else {
      const builtin = builtins.get(t.text);
      const binding = scope.get(t.text);
      const args = e.args;
      if (t.text === 'datasize' || t.text === 'dataoffset' || t.text === 'memoryguard') {
        if (args.length !== 1 || args[0].kind !== 'literal') fail(t.at, t.text + ' expects one literal');
        const arg = args[0].token;
        if (t.text === 'memoryguard') {
          if (!/^\d/.test(arg.text)) fail(arg.at, 'memoryguard expects a numeric literal');
          // No private memory is reserved. The Yul promise therefore returns its argument.
          words.set(t, literal(arg));
        } else {
          const path = stringName(arg, true);
          if (path !== name && !paths.has(path)) fail(arg.at, 'unknown object or data ' + path);
          references.set(t, path);
        }
      } else {
        let arity: number;
        if (builtin) {
          arity = builtin.args;
          results = builtin.results;
        } else if (binding && 'fn' in binding) {
          arity = binding.fn.args.length;
          results = binding.fn.results.length;
          calls.set(t, binding.key);
        } else fail(t.at, 'unknown function or unsupported Cancun builtin ' + t.text);
        if (args.length !== arity) fail(t.at, t.text + ' expects ' + arity + ' arguments, got ' + args.length);
        for (const arg of args) expr(scope, ctx, arg);
      }
    }
    if (results !== expected) fail(t.at, t.text + ' yields ' + results + ' results, expected ' + expected);
  }

  function block(scope: Scope, ctx: Context, stmts: Block) {
    for (const s of stmts) if (s.kind === 'function') {
      if (ctx.init) fail(s.token.at, 'function declaration in loop initialization');
      const key = s.token.text + '@' + s.token.at;
      declare(scope, s.token, { key, fn: s });
      functions.set(key, s);
    }
    for (const s of stmts) {
      switch (s.kind) {
        case 'function': {
          const inner = new Map(scope);
          for (const t of [...s.args, ...s.results]) declare(inner, t, { id: nextVariable++, owner: s });
          block(inner, { fn: s }, s.body);
          break;
        }
        case 'let':
        case 'assign': {
          if (s.value) expr(scope, ctx, s.value, s.targets.length);
          const assigned = new Set<string>();
          for (const t of s.targets) {
            if (assigned.has(t.text)) fail(t.at, 'repeated target ' + t.text);
            assigned.add(t.text);
            if (s.kind === 'let') declare(scope, t, { id: nextVariable++, owner: ctx.fn });
            else variable(scope, ctx, t);
          }
          break;
        }
        case 'expr': expr(scope, ctx, s.value, 0); break;
        case 'if':
          expr(scope, ctx, s.condition);
          block(new Map(scope), ctx, s.body);
          break;
        case 'block': block(new Map(scope), ctx, s.body); break;
        case 'switch': {
          expr(scope, ctx, s.value);
          const seen = new Set<bigint>();
          for (const c of s.cases) {
            const key = literal(c.key);
            if (seen.has(key)) fail(c.key.at, 'duplicate switch case ' + c.key.text);
            seen.add(key);
            words.set(c.key, key);
            block(new Map(scope), ctx, c.body);
          }
          if (s.otherwise) block(new Map(scope), ctx, s.otherwise);
          break;
        }
        case 'for': {
          const loop = new Map(scope);
          block(loop, { ...ctx, init: true, loop: false }, s.init);
          expr(loop, ctx, s.condition);
          block(new Map(loop), { fn: ctx.fn }, s.post);
          block(new Map(loop), { fn: ctx.fn, loop: true }, s.body);
          break;
        }
        case 'continue':
        case 'break':
          if (!ctx.loop) fail(s.token.at, s.kind + ' outside a loop body');
          break;
        case 'leave':
          if (!ctx.fn) fail(s.token.at, 'leave outside a function');
          break;
      }
    }
  }

  block(new Map(), {}, body);
  return { name, at, parts, code: { body, functions, calls, variables, words, references } };
}
