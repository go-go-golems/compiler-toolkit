import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import { area, height, local, width } from './algorithm.ts';
import type { Expr } from './algorithm.ts';
import { emitIO, importIO, IO_BYTES } from './io.ts';
import type { Plan, Slot } from './plan.ts';

/** The WASI command uses a packed byte image followed by aligned result and temporary arrays. */
function layout(plan: Plan) {
  const input = IO_BYTES;
  const inputBytes = area(plan.bounds.input);
  const output = Math.ceil((input+inputBytes)/4)*4;
  const outputBytes = area(plan.bounds.output)*plan.algorithm.output.BYTES_PER_ELEMENT;
  const addresses = new Map<Slot,number>();
  let end = output + outputBytes;
  for (const slot of plan.slots.values()) {
    if (!slot.rows) continue;
    if (slot.stage === plan.algorithm.result) addresses.set(slot,output);
    else {
      const size = slot.stage.buffer.BYTES_PER_ELEMENT;
      const at = Math.ceil(end/size)*size;
      addresses.set(slot,at);
      end = at + slot.width*slot.rows*size;
    }
  }
  // No byte address may overflow a memory32 pointer, including intermediate arrays.
  if (end > 2**32) throw new RangeError('image layout exceeds 32-bit memory');
  return { addresses, pages:Math.ceil(end/65536), buffers:{input,inputBytes,output,outputBytes} };
}

/** Generate counted Mid loops directly from the executor's groups. No image data enters compilation. */
export function lower(plan: Plan) {
  const { addresses, pages, buffers } = layout(plan);
  const m = mid.program({
    mems:[{limits:{min:pages, max:pages}}],
    exports:[{name:'memory', kind:'memory', index:0}],
  });
  const io = importIO(m);
  const filter = m.declare('filter', [], []);
  m.define(filter, b => {
    const c = new MidControl(b);
    const i = (n: number): V => b['i32.const'](n | 0);
    const plus = (v: V, n: number): V => n === 0 ? v : b['i32.add'](v, i(n));
    const times = (v: V, n: number): V => n === 1 ? v : b['i32.mul'](v, i(n));

    function repeat(count: number, body: (v: V) => void) {
      if (count === 1) return body(i(0));
      const header = c.label('loop', ['i32']), done = c.label('done');
      c.goto(header, i(0));
      const [k] = c.bind(header);
      c.branchOut(b['i32.eq'](k, i(count)), done);
      body(k);
      c.goto(header, plus(k,1));
      c.bind(done);
    }
    function address(slot: Slot, x: V, y: V) {
      const total = height(plan.bounds.regions.get(slot.stage.name)!);
      const row = slot.rows === total ? y : slot.rows === 1 ? i(0) : b['i32.rem_u'](y,i(slot.rows));
      const index = b['i32.add'](times(row, slot.width),x);
      return plus(times(index, slot.stage.buffer.BYTES_PER_ELEMENT), addresses.get(slot)!);
    }
    function pixel(slot: Slot, x: V, y: V, e: Expr = slot.stage.expr): V {
      if (e.is('scale')) return times(pixel(slot,x,y,e.arg(0)),e.attrs.factor);
      if (e.is('add')) return b['i32.add'](pixel(slot,x,y,e.arg(0)),pixel(slot,x,y,e.arg(1)));
      if (!e.is('read')) throw new Error('unknown pixel operation ' + e.kind);
      const {dx,dy} = local(plan.bounds, slot.stage.name, e.attrs);
      const xx = plus(x,dx), yy = plus(y,dy);
      if (e.attrs.from === 'input') {
        const cell = b['i32.add'](times(yy,width(plan.bounds.input)),xx);
        return b['i32.load8_u'](cell,{offset:buffers.input,align:0});
      }
      const source = plan.slots.get(e.attrs.from)!;
      if (!source.rows) return pixel(source,xx,yy);
      const at = address(source,xx,yy);
      return source.stage.buffer === Uint16Array
        ? b['i32.load16_u'](at,{offset:0,align:1}) : b['i32.load'](at,{offset:0,align:2});
    }
    for (const group of plan.groups) {
      repeat(group.count, band => {
        const base = plus(times(band,group.step),group.start);
        for (const {slot,offset,rows} of group.fills) {
          repeat(rows, line => {
            const y = b['i32.add'](plus(base,offset),line);
            repeat(slot.width, x => {
              const value = pixel(slot,x,y);
              const at = address(slot,x,y);
              if (slot.stage.buffer === Uint16Array) b['i32.store16'](at,value,{offset:0,align:1});
              else b['i32.store'](at,value,{offset:0,align:2});
            });
          });
        }
      });
    }
    c.ret();
  });
  m.exportFunction('filter',filter);
  emitIO(m,io,filter,buffers);
  const program = m.finish();
  program.ir.apply(tk.std.verifySSA);
  program.ir.apply(verifyMid);
  return program;
}
