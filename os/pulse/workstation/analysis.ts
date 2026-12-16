import { expressionKind } from './runtime'
import { tk } from '@go-go-golems/compiler-toolkit'
import { acyclicTypedSSA } from '../pulse/src/ctk-validation.mjs'

const ir = tk.ir('patchExpressions').use(tk.frag.edges)
const arithmetic = ['add', 'sub', 'mul', 'div', 'mod', 'satAdd', 'max', 'min']
for (const op of ['read', 'constant', 'dynamic', 'write', ...arithmetic])
  ir.op('ui.' + op, {
    args: '*',
    attrs: { ty: 'str' },
    type: (v) => v.attrs.ty,
  })
const verify = acyclicTypedSSA(tk, { name: 'patch-expressions' })
// Dependency graphs for expression trees. Branches and loops stay in the Action interpreter.
export function analyze(bundle, model) {
  const mod = ir.module(),
    graphs: any[] = []
  const program = (name) => bundle.programs.find((p) => p.name === name).wire
  function graph(name, build) {
    const nodes: any[] = []
    mod.fn('program' + graphs.length, [], (b) => {
      function emit(op, type, inputs: any[] = [], detail = {}) {
        const id = nodes.length
        const v = b['ui.' + op](...inputs.map((x) => x.v), { ty: type })
        nodes.push({ id, op, type, ...detail, inputs: inputs.map((x) => x.id) })
        return { v, id, type }
      }
      function visit(x): any {
        if (!x || typeof x !== 'object')
          return emit('constant', typeof x, [], { value: x })
        if (x.$ === 'get') {
          const field = x.args[0],
            t = model.state.fields[field]
          return emit('read', t.kind ?? t, [], { field })
        }
        const inputs = (x.$ ? x.args : Object.values(x)).map(visit)
        if (arithmetic.includes(x.$)) {
          if (
            inputs.length !== 2 ||
            inputs.some(
              (i) =>
                !['u32', 'f32', 'f64', 'number', 'dynamic'].includes(i.type),
            )
          )
            throw Error(name + ' · ' + x.$ + ' needs two numbers')
          return emit(x.$, 'number', inputs)
        }
        return emit('dynamic', expressionKind(x.$), inputs, {
          operation: x.$ ?? 'collection',
        })
      }
      function statements(code) {
        for (const [op, x, y, z, w] of code) {
          if (op === 'set') {
            const field = model.state.fields[x],
              type = field.kind ?? field
            const rhs = visit(y)
            if (
              ['u32', 'f32', 'f64'].includes(type) &&
              !['u32', 'f32', 'f64', 'number', 'dynamic'].includes(rhs.type)
            )
              throw Error(name + ' · ' + x + ' expects ' + type)
            const expected = type === 'bool' ? 'boolean' : type
            if (
              ['string', 'boolean'].includes(expected) &&
              rhs.type !== 'dynamic' &&
              rhs.type !== expected &&
              rhs.type !== type
            )
              throw Error(name + ' · ' + x + ' expects ' + type)
            emit('write', type, [rhs], { field: x })
          } else if (op === 'if' || op === 'ifSome') {
            const test = visit(x)
            if (
              op === 'if' &&
              !['bool', 'boolean', 'dynamic'].includes(test.type)
            )
              throw Error(name + ' · expected boolean condition')
            statements(y)
            statements(z)
          } else if (op === 'repeat' || op === 'each') {
            visit(x)
            statements(z)
          } else
            for (const part of [x, y, z, w]) if (part !== undefined) visit(part)
        }
      }
      function expressions(x) {
        if (x?.$) visit(x)
        else if (x && typeof x === 'object')
          Object.values(x).forEach(expressions)
      }
      build(statements, expressions)
      b.ret()
    })
    graphs.push({ name, nodes })
  }
  graph(model.view, (_, expressions) => expressions(program(model.view)))
  for (const h of model.handlers)
    graph(h.program, (statements) => statements(program(h.program).code))
  mod.apply(verify)
  return {
    verified: 'CTK · SSA and reachable DAG',
    execution: 'Action interpreter',
    graphs,
  }
}
