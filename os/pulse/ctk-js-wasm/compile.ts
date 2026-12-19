import {
  tk,
  type AnyBuilder,
  type AnyValue as V,
  type Block,
} from '@go-go-golems/compiler-toolkit'
import {
  typedParams,
  verifyMid,
  mid,
  type MidType,
} from '@go-go-golems/ctk-mid'
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm'
import { RuntimeModule } from '../../../apps/js/src/rtq/module.ts'
import { I32_TAGGING } from '../../../apps/js/src/rtq/representation.ts'
import { speculate } from '../../../apps/js/src/speculate.ts'
import { checkElimination } from '../../../apps/js/src/checks.ts'
import { defineTjs } from '../../../apps/js/src/lower.ts'
import {
  bodyName,
  checkedName,
  layout,
  signature,
  type Image,
  type IgnFn,
  type IgnModule,
} from './abi'

type Edge = { block: Block<any>; args: V[] }
const refs = (n: number): MidType[] => Array(n).fill('externref')

// Budgeted functions with loops or calls must stay on the metered path.
// Acyclic leaves have a finite upper bound (their number of ign sites).
function leaf(f: IgnFn) {
  const { rpo } = tk.std.depthFirst(f)
  const seen = new Set<Block<any>>()
  for (const block of rpo) {
    seen.add(block)
    if (block.terminator!.edges.some((e: Edge) => seen.has(e.block)))
      return false
  }
  return true
}

function lowerBody(
  m: RuntimeModule,
  f: IgnFn,
  b: AnyBuilder,
  args: V[],
  ids: Map<V, number>,
) {
  const blocks = new Map<Block<any>, Block<any>>()
  const values = new Map<V, V>()
  const of = (v: V) => {
    const value = values.get(v)
    if (!value) throw Error(f.name + ' missing ' + v.ref)
    return value
  }
  const { rpo } = tk.std.depthFirst(f)
  f.params.forEach((v, i) => values.set(v, args[i]))
  for (const block of rpo) {
    const dst =
      block === f.entry
        ? (b.current as Block<any>)
        : (b.block(block.name) as Block<any>)
    blocks.set(block, dst)
    const params = typedParams(b, dst, refs(block.params.length))
    block.params.forEach((v, i) => values.set(v, params[i]))
  }
  const edge = ({ block, args }: Edge) => blocks.get(block)!.to(...args.map(of))
  const host = (name: string, ty: string, ...operands: V[]) =>
    b.call(...operands, { func: m.index(name), ty }) as V
  for (const block of rpo) {
    b.at(blocks.get(block)!)
    const ops = block.values()
    const test = ops.at(-2),
      branch = ops.at(-1)!
    // Edge parameters are uses too. No value may escape the fused pair.
    const paired =
      branch.kind === 'br' &&
      test?.kind === 'to_boolean' &&
      test.uses.length === 1 &&
      branch.own[0] === test &&
      branch.args.filter((x) => x === test).length === 1
    let testId: V | undefined
    for (const v of ops) {
      if (v.kind === 'arg') continue
      b.origin(v)
      if (v.loc) b.loc(v.loc.where, v.loc.text)
      else b.loc(null)
      const id = b['i32.const'](ids.get(v)!) as V
      if (paired && v === test) {
        testId = id
        continue
      }
      if (!v.op.terminator) {
        const out = host(
          signature(v),
          v.hasResult ? 'externref' : '',
          id,
          ...v.args.map(of),
        )
        if (v.hasResult) values.set(v, out)
        continue
      }
      const edges = (v.edges as Edge[]).map(edge)
      if (v.kind === 'br') {
        let flag: V
        if (testId && test) {
          b.origin(test, v)
          flag = host('testBranch', 'i32', testId, id, of(test.args[0]))
          b.origin(v)
        } else flag = host('branch', 'i32', id, of(v.own[0]))
        b.br(flag, edges[0], edges[1])
        continue
      }
      const operands = v.own.map(of)
      host('step', '', id)
      switch (v.kind) {
        case 'jump':
          b.jump(edges[0])
          break
        case 'catch_branch':
          b.br(host('pending', 'i32'), edges[0], edges[1])
          break
        case 'switch': {
          const last = edges.pop()
          b.switch(
            host('case', 'i32', id, operands[0]),
            edges.map((e, i) => [i, e]),
            last,
          )
          break
        }
        case 'ret':
          b.ret(...operands)
          break
        case 'throw':
          host('raise', '', operands[0])
          b.unreachable()
          break
        case 'trap':
          b.unreachable()
          break
        default:
          throw Error('Unknown ign terminator ' + v.kind)
      }
    }
  }
}

export function lowerHosted(module: IgnModule) {
  const { host, ids, operations } = layout(module)
  const m = new RuntimeModule(I32_TAGGING)
  m.exported = (name) => name.startsWith('js:') || name.startsWith('i32:')
  m.importFunction('host', 'step', ['i32'], [])
  m.importFunction('host', 'branch', ['i32', 'externref'], ['i32'])
  m.importFunction('host', 'testBranch', ['i32', 'i32', 'externref'], ['i32'])
  m.importFunction('host', 'pending', [], ['i32'])
  m.importFunction('host', 'case', ['i32', 'externref'], ['i32'])
  m.importFunction('host', 'raise', refs(1), [])
  for (const [name, v] of operations)
    m.importFunction(
      'ign',
      name,
      ['i32', ...refs(v.args.length)],
      refs(v.hasResult ? 1 : 0),
    )
  for (const f of module.fns)
    m.declare(bodyName(f.name), refs(f.params.length), refs(1))
  for (const f of module.fns)
    m.define(m.index(bodyName(f.name)), (b, ...args) =>
      lowerBody(m, f, b, args, ids),
    )

  const { tjs, rejected } = speculate(module)
  for (const f of [...tjs.fns]) {
    if (
      !leaf(module.fn(f.name)) ||
      f.blocks.some((blk) => blk.values().some((v) => v.kind === 'call_int32'))
    ) {
      rejected.set(
        f.name,
        'Loops and calls retain per-operation fuel accounting',
      )
      tjs.remove(f.name)
    }
  }
  if (tjs.fns.length) {
    tjs.apply(checkElimination)
    defineTjs(m, tjs, checkedName)
  }
  const program = m.finish()
  program.ir.apply(verifyMid)
  return { program, tjs, rejected, host }
}

export function emitHosted(module: IgnModule, keepOrigins = false) {
  const { program, tjs, rejected, host } = lowerHosted(module)
  mid.standard.run(program.ir)
  const output = emitModule(program.module, program.ir, { keepOrigins })
  const bytes = encode(output.module)
  const image: Image = {
    bytes,
    integers: tjs.fns.map((f) => f.name),
    refusals: Object.fromEntries(rejected),
    functions: module.fns.length,
    imports: program.module.imports.length,
    sites: host.attrs.length,
    host,
  }
  return { image, output }
}

export function compileHosted(module: IgnModule): Image {
  return emitHosted(module).image
}
