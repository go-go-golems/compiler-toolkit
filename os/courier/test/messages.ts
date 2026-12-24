import { Process, identity, planStops, web } from '../src/index.ts';
import { assemble } from '../examples/programs.ts';

// Use a real frame layout for home tests. The protocol supplies the request number.
const plan = planStops(await assemble('print', `(module (import "os" "putc" (func $out (param i32)))
  (func (export "main") (loop $again i32.const 120 call $out br $again)))`));
export const TEXT = plan.text;
const initial = JSON.parse(new TextDecoder().decode(Process.start(plan.lower(), web, 'main').freeze()));
export const image = (n: number, program = identity(TEXT)) => new TextEncoder().encode(JSON.stringify({ ...initial, program, n }));
export const putc = (c: string) => ({ op: 'os.putc', args: [c.charCodeAt(0)], data: new Uint8Array(0) });
