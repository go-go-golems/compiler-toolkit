import { Mid, verifyMid } from '@go-go-golems/ctk-mid'
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm'
import { tk } from '@go-go-golems/compiler-toolkit'
function buildKernel(names, emit) {
  const ir = Mid.module(),
    params = names.map(() => 'f32'),
    results = ['f32', 'f32', 'f32', 'f32']
  const f = ir.fn(
    'pixel',
    params.map(() => null),
    (b, ...args) => b.ret(...emit(b, ...args)),
  )
  const types = [{ params, results }]
  Object.assign(f.meta, { index: 0, params, results, locals: [] })
  Object.assign(ir.meta, {
    fnNames: ['pixel'],
    funcTypes: types,
    types,
    imports: 0,
    globals: [],
    tables: [],
    tags: [],
  })
  ir.apply(tk.seq(tk.std.verifySSA, verifyMid))
  const shell = {
    types,
    imports: [],
    funcs: [0],
    tables: [],
    mems: [],
    globals: [],
    tags: [],
    exports: [{ name: 'pixel', kind: 'func', index: 0 }],
    start: null,
    elems: [],
    dataCount: null,
    codes: [],
    datas: [],
    names: new Map(),
    customs: [],
  }
  return encode(emitModule(shell as any, ir).module)
}
import { requireThat as check } from '../os/kernel'
const names = ['dx', 'dy', 'radius', 'pressure', 'opacity', 'r', 'g', 'b', 'a']
export function compileBrush(p) {
  const { pixel, footprint } = p.wire
  check(
    p.dialect === 'brush/1' &&
      Number.isInteger(footprint.maxRadius) &&
      footprint.maxRadius > 0 &&
      footprint.maxRadius <= 64 &&
      Array.isArray(pixel) &&
      pixel.length === 4,
    'Invalid footprint or color',
  )
  return buildKernel(names, (b, ...args) => {
    const constant = (x) =>
      b['f32.const'](new Uint32Array(new Float32Array([x]).buffer)[0])
    let left = 256
    function lower(x) {
      check(--left >= 0, 'Brush work exceeded')
      if (Number.isFinite(x)) return constant(x)
      const [a, d, e] = x.args
      if (x.$ === 'param') {
        const i = names.indexOf(a)
        if (i >= 0) return args[i]
        const value = p.params.find((k) => k.key === a)?.value
        check(Number.isFinite(value), 'Unknown brush parameter')
        return constant(value)
      }
      if (x.$ === 'field') {
        check(
          a.$ === 'param' &&
            a.args[0] === 'color' &&
            ['r', 'g', 'b', 'a'].includes(d),
          'Expected color channel',
        )
        return args[names.indexOf(d)]
      }
      const op = (name, ...args) => b['f32.' + name](...args)
      if (x.$ === 'clamp')
        return op('min', op('max', lower(a), lower(d)), lower(e))
      if (['sqrt', 'abs'].includes(x.$)) return op(x.$, lower(a))
      if (['add', 'mul', 'sub', 'div', 'min', 'max', 'and'].includes(x.$))
        return op(x.$ === 'and' ? 'mul' : x.$, lower(a), lower(d))
      if (['lt', 'lte', 'gt', 'gte'].includes(x.$))
        return op(
          'convert_i32_u',
          op(x.$.replace('te', 'e'), lower(a), lower(d)),
        )
      throw Error('Unknown brush intrinsic')
    }
    return pixel.map(lower)
  })
}
