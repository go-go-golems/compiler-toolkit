// Research-only transformation of the current compiler's verified bytecode.
import { verifyBytecode } from '@go-go-golems/ctk-common-lisp';

export function elide(program, removed) {
  verifyBytecode(program);
  const used = new Set();
  for (const fn of program.functions) {
    for (const id of fn.captures) used.add(id);
    for (const op of fn.instructions) {
      if (op.op === 'read') used.add(op.id);
      if (op.op === 'set' && typeof op.target === 'number') used.add(op.target);
      if (op.op === 'reserve') for (const id of op.ids) used.add(id);
    }
  }
  function rewrite(fn, owner) {
    const ops = fn.instructions, targets = new Set(), changes = new Map();
    for (const op of ops) {
      if (op.pc !== undefined) targets.add(op.pc);
      if (op.op === 'tagbody') for (const pc of op.targets) targets.add(pc);
    }
    for (const [end, binding] of ops.entries()) {
      if (binding.op !== 'bind' || !binding.ids.length) continue;
      const start = end - binding.ids.length;
      if (ops[start - 1]?.op !== 'scope' || targets.has(end)) continue;
      if (binding.ids.some((id, i) => {
        const b = program.bindings[id];
        return b.owner !== owner || b.kind !== 'function' || targets.has(start+i) ||
          ops[start+i].op !== 'closure';
      })) continue;
      const ids = binding.ids.filter((id, i) => {
        const b = program.bindings[id];
        if (used.has(id) || b.indirect || b.captured || b.assigned) return true;
        changes.set(start+i, null);
        removed({ owner, id, name: b.name, lambda: ops[start+i].id });
        return false;
      });
      if (ids.length !== binding.ids.length)
        changes.set(end, ids.length ? { ...binding, ids } : null);
    }
    if (!changes.size) return fn;
    // Positions rather than instructions denote jump destinations. All
    // branches into the interior of an edited group were excluded above.
    const boundary = [], kept = [];
    for (const [pc, op] of ops.entries()) {
      boundary.push(kept.length);
      const next = changes.has(pc) ? changes.get(pc) : op;
      if (next) kept.push(next);
    }
    boundary.push(kept.length);
    const instructions = kept.map(op => op.op === 'tagbody' ? { ...op, targets:op.targets.map(p => boundary[p]) }
      : op.pc !== undefined ? { ...op, pc:boundary[op.pc] } : op);
    return { ...fn, instructions };
  }
  const result = { ...program, functions:program.functions.map(rewrite) };
  verifyBytecode(result);
  return result;
}

// Only this freshly decoded file gets a visitor. Never patch a class or
// reuse a linked file in another world. The graph invalidates descendants.
export function instrument(file, transform, report) {
  const original = file.instantiate.bind(file);
  file.instantiate = (world, visit) => original(world, graph => {
    const program = graph.get('bytecode');
    report.programs++;
    report.functions += program.functions.length;
    const selected = transform ? elide(program, ({ name }) => {
      const key = world.symbol(name).name;
      report.omitted[key] = (report.omitted[key] ?? 0) + 1;
    }) : program;
    verifyBytecode(selected);
    report.instructions += selected.functions.reduce((n, fn) => n + fn.instructions.length, 0);
    graph.set('bytecode', selected);
    return visit(graph);
  });
  return file;
}
