import { hm } from '@go-go-golems/ctk-hm';
import { withSlots } from './allocate.ts';

const graph = withSlots(hm.compiler(`
  let rec sum = fun n ->
    let a = n + -1 in
    let b = a + 1 in
    if b == 0 then 0 else b + sum a
  in let x = sum 5 in let y = x + 1 in let z = y + 1 in (x,z)
`));
const { program, frames } = graph.get('allocation');
console.table(frames);
console.log(hm.run(program));
