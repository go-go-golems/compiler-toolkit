import { tk } from '@go-go-golems/compiler-toolkit'
import { Mid } from '@go-go-golems/ctk-mid'
const a = tk.ir('probe')
const b = a.op('ssr.test', { args: 1, eval: ([x]) => +(x === 38) })
console.log('same definition', a === b, 'names', a.opNames)
console.log('fresh definition', tk.ir('other').opNames)
console.log('Mid count', Mid.opNames.length, 'extended?', Mid.opNames.includes('ssr.test'))
try { a.extend('unknown', { cost: 1 }) } catch (e) { console.log(e.message) }
