import { tk } from '@go-go-golems/compiler-toolkit';
import type { ExpansionContext } from './expand.ts';
import type { Word } from './heap.ts';
import type { World } from './world.ts';
import type { Occurrence } from './reader.ts';
import type { Binding, Context, CoreProgram, Expr, Lambda, Optional, Span } from './core.ts';
import { compiler } from './resolve.ts';
import { verifyCore } from './analyze.ts';

type Op = (
  | { op: 'literal'; index: number }
  | { op: 'read' | 'closure' | 'return' | 'supplied'; id: number }
  | { op: 'global' | 'function' | 'defun'; name: Word }
  | { op: 'set'; target: number | Word }
  | { op: 'specialDef'; name: Word; init: boolean }
  | { op: 'ifBound'; name: Word; pc: number }
  | { op: 'jump' | 'branch' | 'protect'; pc: number }
  | { op: 'values' | 'mvCall'; count: number }
  // A known source name is a hint, never proof of the actual callee.
  | { op: 'call'; count: number; direct?: Word }
  | { op: 'one' | 'drop' | 'done' | 'progv' | 'scope' | 'leave' | 'throw' | 'cleanup' | 'resume' }
  | { op: 'argument'; id: number; pc?: number }
  | { op: 'reserve' | 'bind' | 'mvBind'; ids: number[] }
  | { op: 'block'; id: number; pc: number; context: Context }
  | { op: 'catch'; pc: number; context: Context }
  | { op: 'tagbody'; id: number; targets: number[] }
  | { op: 'go'; id: number; index: number }
);

export type Instruction = Op & { span: Span };

export type Code = {
  captures: number[];
  required: number[];
  optional: number[];
  rest?: number;
  keys?: { keyword: Word; id: number }[];
  allowOtherKeys: boolean;
  instructions: Instruction[];
  name?: Word;
  doc?: string;
};

export type Bytecode = {
  // A cell represents shared mutation or a location reserved before a recursive closure exists.
  bindings: (Binding & { indirect: boolean })[];
  literals: Word[];
  functions: Code[];
};

/** Lower one function without touching the heap. Its closures refer to child
 * code by program-local index and to constants by index in the shared vector. */
function lower(fn: Lambda, literal: (word: Word) => number, bindings: Bytecode['bindings']): Code {
  const instructions: Instruction[] = [];
  const params = fn.params;
  function emit<T extends Op>(operation: T, span: Span) {
    const op = { ...operation, span };
    instructions.push(op);
    return op;
  }

  // A supplied value and its default share the same bind instruction. Bind the
  // supplied-p flag afterwards so the default sees only preceding bindings.
  function argument(id: number, optional?: Optional) {
    const span = optional?.init.span ?? fn.body.span;
    if (optional) {
      const arg = emit({ op: 'argument', id, pc: 0 }, span);
      expression(optional.init);
      arg.pc = instructions.length;
    } else emit({ op: 'argument', id }, span);
    emit({ op: 'bind', ids: [id] }, span);
    if (optional?.supplied !== undefined) {
      emit({ op: 'supplied', id }, span);
      emit({ op: 'bind', ids: [optional.supplied] }, span);
    }
  }

  function expression(e: Expr): void {
    const { span, context } = e;
    const put = <T extends Op>(op: T) => emit(op, span);
    // Most operators produce a single packet. Several structured operators
    // already pass their context to the body and must not project it twice.
    let multiple = false;
    switch (e.tag) {
      case 'literal': put({ op: 'literal', index: literal(e.value) }); break;
      case 'read': put({ op: 'read', id: e.id }); break;
      case 'global': case 'function': put({ op: e.tag, name: e.name }); break;
      case 'set':
        expression(e.value);
        put({ op: 'set', target: e.target });
        break;
      case 'seq': return e.forms.forEach(expression);
      case 'if': {
        expression(e.test);
        const branch = put({ op: 'branch', pc: 0 });
        expression(e.then);
        const join = put({ op: 'jump', pc: 0 });
        branch.pc = instructions.length;
        expression(e.else);
        join.pc = instructions.length;
        return;
      }
      case 'let': {
        put({ op: 'scope' });
        const ids = e.bindings.map(x => x.id);
        if (e.recursive && ids.length) {
          for (const id of ids) bindings[id].indirect = true;
          put({ op: 'reserve', ids });
        }
        for (const { id, init } of e.bindings) {
          expression(init);
          if (e.sequential) put({ op: 'bind', ids: [id] });
        }
        if (!e.sequential && ids.length) put({ op: 'bind', ids });
        expression(e.body);
        put({ op: 'leave' });
        return;
      }
      case 'lambda': case 'defun':
        put({ op: 'closure', id: e.id });
        if (e.tag === 'defun') put({ op: 'defun', name: e.name });
        break;
      case 'specialDef': {
        const skip = e.init && !e.always ? put({ op: 'ifBound', name: e.name, pc: 0 }) : undefined;
        if (e.init) expression(e.init);
        put({ op: 'specialDef', name: e.name, init: !!e.init });
        if (skip) {
          const join = put({ op: 'jump', pc: 0 });
          skip.pc = instructions.length;
          put({ op: 'specialDef', name: e.name, init: false });
          join.pc = instructions.length;
        }
        break;
      }
      case 'call': case 'mvCall': case 'values':
        if (e.tag !== 'values') expression(e.fn);
        e.args.forEach(expression);
        if (e.tag === 'call' && e.fn.tag === 'function')
          put({ op: 'call', count: e.args.length, direct: e.fn.name });
        else put({ op: e.tag, count: e.args.length });
        multiple = true;
        break;
      case 'progv':
        put({ op: 'scope' });
        expression(e.names);
        expression(e.values);
        put({ op: 'progv' });
        expression(e.body);
        put({ op: 'leave' });
        return;
      case 'mvBind':
        put({ op: 'scope' });
        expression(e.value);
        put({ op: 'mvBind', ids: e.ids });
        expression(e.body);
        put({ op: 'leave' });
        return;
      case 'mvProg1':
        expression(e.value);
        expression(e.body);
        multiple = e.value.context === 'all';
        break;
      case 'catch': case 'block': {
        if (e.tag === 'catch') expression(e.key);
        const target = e.tag === 'block' ? put({ op: 'block', id: e.id, pc: 0, context })
          : put({ op: 'catch', pc: 0, context });
        expression(e.body);
        put({ op: 'leave' });
        target.pc = instructions.length;
        return;
      }
      case 'return':
        expression(e.value);
        put({ op: 'return', id: e.id });
        return;
      case 'throw':
        expression(e.key);
        expression(e.value);
        put({ op: 'throw' });
        return;
      case 'tagbody': {
        const targets: number[] = [];
        put({ op: 'tagbody', id: e.id, targets });
        for (const form of e.forms) {
          targets.push(instructions.length);
          expression(form);
        }
        // A trailing tag designates the normal exit, still inside the record.
        targets.push(instructions.length);
        put({ op: 'leave' });
        put({ op: 'literal', index: literal(1n) }); // NIL has a fixed word in every World.
        break;
      }
      case 'go':
        put({ op: 'go', id: e.id, index: e.index });
        return;
      case 'protect': {
        const target = put({ op: 'protect', pc: 0 });
        expression(e.value);
        put({ op: 'cleanup' });
        target.pc = instructions.length;
        expression(e.cleanup);
        put({ op: 'resume' });
        multiple = true;
        break;
      }
    }
    if (context === 'discard') put({ op: 'drop' });
    else if (context === 'one' && multiple) put({ op: 'one' });
  }

  for (const id of params.required) argument(id);
  for (const x of params.optional) argument(x.id, x);
  if (params.rest !== undefined) argument(params.rest);
  for (const x of params.keys ?? []) argument(x.id, x);
  for (const { id, init } of params.aux) {
    expression(init);
    emit({ op: 'bind', ids: [id] }, init.span);
  }
  expression(fn.body);
  emit({ op: 'done' }, fn.body.span);
  return {
    name: fn.name, doc: fn.doc, captures: [...fn.captures], required: [...params.required],
    optional: params.optional.map(x => x.id), rest: params.rest,
    keys: params.keys?.map(({ keyword, id }) => ({ keyword, id })),
    allowOtherKeys: params.allowOtherKeys, instructions,
  };
}

export function compileBytecode(core: CoreProgram): Bytecode {
  verifyCore(core);
  const literals: Word[] = [];
  const indices = new Map<Word, number>();
  function literal(word: Word) {
    const known = indices.get(word);
    if (known !== undefined) return known;
    const index = literals.push(word) - 1;
    indices.set(word, index);
    return index;
  }
  const bindings = core.bindings.map(b => ({ ...b, indirect: b.assigned && b.captured }));
  const program = { bindings, literals, functions: core.lambdas.map(fn => lower(fn, literal, bindings)) };
  tk.stage('cl.verify-bytecode', () => verifyBytecode(program));
  return program;
}

/** Extend the form compiler without installing definitions or creating a VM. */
export function bytecodeCompiler(world: World, occurrence: Occurrence, context?: ExpansionContext) {
  const graph = compiler(world, occurrence, context).node('bytecode', ['core'], compileBytecode);
  graph.stages().get('bytecode').output('Bytecode').doc({
    summary: 'Inspect verified packet instructions, control destinations and shared literal slots.',
  });
  return graph;
}

/** Relocation supplies already resolved code. This graph has no source stages. */
export function fromCore(core: CoreProgram) {
  return tk.graph('Common Lisp load')
    .node('core', () => core)
    .node('bytecode', ['core'], compileBytecode);
}

type Region = { start: number; base: number; outer?: Region } & (
  | { op: 'scope' | 'catch' | 'block' | 'tagbody' | 'pending' }
  | { op: 'protect'; pc: number; pending: Region }
);

/** Check compiler output, including implicit incoming packets at nonlocal
 * destinations. A scope introduced at one program point has one Region object,
 * so joins can compare the complete stack of active regions by identity. */
export function verifyBytecode(program: Bytecode): void {
  walkBytecode(program);
}

/** State on entry. A declaration seeds targets even when a local instruction
 * cannot be proved to transfer there. These are separate from normal edges. */
export interface BytecodePoint {
  depth: number;
  region?: Region;
  normal: number[];
  targets: number[];
}

/** Visit each verified function in discovery order. The first predecessor of
 * every non-entry point precedes it in the map. VM compilation needs only the
 * verifier's working states and never materializes successor lists. */
export function walkBytecode(program: Bytecode, visit?: (id: number, points: ReadonlyMap<number, BytecodePoint>) => void): void {
  const { bindings, functions, literals } = program;
  if (!functions.length) throw Error('bytecode has no entry function');
  // A nested function can transfer to a target declared by another function.
  const tags = new Map<number, number>();
  const blocks = new Set<number>();
  const reserved = new Set<number>();
  for (const fn of functions) {
    for (const op of fn.instructions) {
      if (op.op === 'tagbody') tags.set(op.id, op.targets.length);
      if (op.op === 'block') blocks.add(op.id);
      if (op.op === 'reserve') for (const id of op.ids) reserved.add(id);
    }
  }
  bindings.forEach((b, id) => {
    if ((reserved.has(id) && b.kind !== 'function') || b.indirect !== (reserved.has(id) || (b.assigned && b.captured)))
      throw Error('inconsistent storage for binding ' + id);
  });
  functions.forEach((fn, owner) => {
    const code = fn.instructions;
    let pc = 0;
    function check(valid: boolean, message: string): asserts valid {
      if (!valid) throw Error('bytecode function ' + owner + ' instruction ' + pc + ': ' + message);
    }
    function index(n: number, length: number, label: string) {
      check(Number.isInteger(n) && n >= 0 && n < length, 'invalid ' + label + ' ' + n);
    }
    const jump = (to: number) => index(to, code.length, 'target');
    const locals = new Set(fn.captures);
    function binding(id: number, local = false) {
      index(id, bindings.length, 'binding');
      check(bindings[id].owner === owner || (!local && locals.has(id)), 'inaccessible binding ' + id);
    }
    const parameter = (id: number) => binding(id, true);
    for (const id of fn.captures) {
      index(id, bindings.length, 'capture');
      check(bindings[id].owner !== owner && bindings[id].captured, 'invalid capture ' + id);
    }
    fn.required.forEach(parameter);
    fn.optional.forEach(parameter);
    if (fn.rest !== undefined) parameter(fn.rest);
    fn.keys?.forEach(x => parameter(x.id));

    // A transfer terminates a path, but even unreachable instructions should
    // have well-formed addresses. Check every immediate before following edges.
    for (pc = 0; pc < code.length; pc++) {
      const op = code[pc];
      if ('pc' in op && op.pc !== undefined) jump(op.pc);
      if ('count' in op) check(Number.isInteger(op.count) && op.count >= 0, 'invalid operand count');
      switch (op.op) {
        case 'literal': index(op.index, literals.length, 'literal'); break;
        case 'closure':
          index(op.id, functions.length, 'function');
          for (const id of functions[op.id].captures) binding(id);
          break;
        case 'argument': case 'supplied': parameter(op.id); break;
        case 'block': case 'tagbody':
          binding(op.id, true);
          check(bindings[op.id].kind === 'exit', 'invalid lexical destination');
          if (op.op === 'tagbody') op.targets.forEach(jump);
          break;
        case 'read': binding(op.id); break;
        case 'set': if (typeof op.target === 'number') binding(op.target); break;
        case 'return':
          binding(op.id);
          check(blocks.has(op.id), 'missing block target');
          break;
        case 'go':
          binding(op.id);
          index(op.index, tags.get(op.id) ?? 0, 'tag index');
          break;
        case 'bind': case 'reserve': case 'mvBind': op.ids.forEach(parameter); break;
      }
    }

    const work: number[] = [];
    const states = new Map<number, { depth: number; region?: Region }>();
    const points = visit && new Map<number, BytecodePoint>();
    let point: BytecodePoint | undefined;
    function edge(to: number, depth: number, region?: Region, target = false) {
      jump(to);
      if (point) {
        if (target) point.targets.push(to);
        else point.normal.unshift(to); // fallthrough, if present, is added last
      }
      const previous = states.get(to);
      if (previous) {
        check(previous.depth === depth, 'inconsistent packet depth at ' + to);
        check(previous.region === region, 'inconsistent control scope at ' + to);
      } else {
        states.set(to, { depth, region });
        work.push(to);
      }
    }
    pc = 0;
    edge(0, 0);
    while (work.length) {
      pc = work.pop()!;
      const op = code[pc];
      let { depth, region } = states.get(pc)!;
      if (points) {
        point = { depth, region, normal: [], targets: [] };
        points.set(pc, point);
      }
      function consume(count: number) {
        check(depth - count >= (region?.base ?? 0), 'packet stack underflow');
        depth -= count;
      }
      switch (op.op) {
        case 'literal': case 'read': case 'closure': case 'supplied': case 'function': case 'global':
          depth++;
          break;
        case 'one': case 'set': case 'defun': consume(1); depth++; break;
        case 'specialDef': if (op.init) consume(1); depth++; break;
        case 'drop': case 'mvBind': consume(1); break;
        case 'progv':
          check(region?.op === 'scope', 'missing dynamic binding scope');
          consume(2);
          break;
        case 'bind': consume(op.ids.length); break;
        case 'values': consume(op.count); depth++; break;
        case 'call': case 'mvCall': consume(op.count + 1); depth++; break;
        case 'argument':
          if (op.pc === undefined) depth++;
          else edge(op.pc, depth + 1, region);
          break;
        case 'jump': edge(op.pc, depth, region); continue;
        case 'ifBound': edge(op.pc, depth, region); break;
        case 'branch': consume(1); edge(op.pc, depth, region); break;
        case 'scope': case 'catch': case 'block': case 'tagbody':
          if (op.op === 'catch') consume(1);
          if (op.op === 'block' || op.op === 'catch') {
            edge(op.pc, depth + (op.context === 'discard' ? 0 : 1), region, true);
          }
          region = { op: op.op, start: pc, base: depth, outer: region };
          if (op.op === 'tagbody') for (const to of op.targets) edge(to, depth, region, true);
          break;
        case 'leave':
          check(!!region && region.op !== 'protect' && region.op !== 'pending', 'unmatched leave');
          check(depth === region.base || depth === region.base + 1, 'invalid scope result');
          region = region.outer;
          break;
        case 'protect': {
          // A normal saved packet and a pending transfer enter the same
          // cleanup, both with the protected form's original stack depth.
          const pending: Region = { op: 'pending', start: pc, base: depth, outer: region };
          edge(op.pc, depth, pending, true);
          region = { op: 'protect', start: pc, base: depth, outer: region, pending, pc: op.pc };
          break;
        }
        case 'cleanup':
          consume(1);
          check(region?.op === 'protect' && depth === region.base && pc + 1 === region.pc, 'invalid cleanup entry');
          region = region.pending;
          break;
        case 'resume':
          check(region?.op === 'pending' && depth === region.base, 'invalid cleanup result');
          region = region.outer;
          depth++;
          break;
        case 'reserve': break;
        case 'go': continue;
        case 'return': consume(1); continue;
        case 'throw': consume(2); continue;
        case 'done':
          check(!region && depth === 1, 'expected one result packet and no active scope');
          continue;
      }
      edge(pc + 1, depth, region);
    }
    if (points) visit!(owner, points);
  });
}
