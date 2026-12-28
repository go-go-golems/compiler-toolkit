// From the CTK root with node --conditions=ctk-source
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
const {compiler, lowerSample} = await import(resolve('apps/circuit/src/index.ts'))
const {decode} = await import(resolve('apps/wasm/src/binary.ts'))

function trace(name, js) {
  const g = compiler({js, strictZero: true})
  const raw = g.get('kernel')
  const {kernel, report} = g.get('opt')
  const {wasm, midText, origins} = lowerSample(kernel)
  const m = new WebAssembly.Module(new Uint8Array(wasm))
  const imports = WebAssembly.Module.imports(m)
  const body = decode(wasm).codes[0].body
  console.log(name, js)
  console.log('CK before', String(raw.mod.fn(raw.fn)))
  console.log('CK after', String(kernel.mod.fn(kernel.fn)))
  console.log('values', report.built, report.kept, report.counts)
  console.log('Mid', midText, '\norigins', JSON.stringify(origins))
  console.log('Wasm imports', imports, 'instructions', body.length)
  if (name === 'advance') {
    for (const i of body) console.log(i.at, i.op, i.x ?? '')
  }
  assert.deepEqual(imports, [])
  return new WebAssembly.Instance(m).exports
}

const add = trace('advance',
  'let phase=0; function tick(step) {"use kernel"; phase += step; return phase;}')
const state = new Float64Array(add.memory.buffer, 16, 2)
const out = new Float64Array(add.memory.buffer, 64, 2)
state.set([0,10])
for (const x of [2, 2]) {
  add.sample(16,64,x)
  console.log('state', [...state], 'result', [...out])
}
assert.deepEqual([...out],[4,14])
assert.deepEqual([...state],[4,14])

const square = trace('twice',
  'function square(x) {"use kernel"; return x*x;} ' +
  'function tick(x) {"use kernel"; return square(x)+square(x);}')
square.sample(16,64,3)
const twice = [...new Float64Array(square.memory.buffer,64,2)]
assert.deepEqual(twice,[18,18])
console.log('result',twice)

const sin = trace('sine',
  'function tick(x) {"use kernel"; return Math.sin(x);}')
const pair = new Float64Array(sin.memory.buffer,64,2)
for (const x of [-0,0,Math.PI/6,Math.PI/2,Math.PI,2*Math.PI]) {
  sin.sample(16,64,x)
  assert(Object.is(pair[0],pair[1]))
  console.log('x',x,'CK',pair[0],'host',Math.sin(x),
              'same',Object.is(pair[0],Math.sin(x)))
}
