// The data URLs supply two in-memory modules to Node for this observation only.
const url = source => "data:text/javascript," + encodeURIComponent(source)
const store = url("export let count = 0; export function inc(){ count++ }")
const main = url(`import { count, inc } from '${store}';
export const read = () => count;
export { inc };`)
const ui = await import(main)
const first = ui.read()
ui.inc()
const a = await import(store)
const b = await import(store)
console.log(first, ui.read(), a.count, a === b)
