import { MidControl } from '@go-go-golems/ctk-mid';
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';

// One WASI iovec at byte 0 (address, length) and a count at 8.
export const IO_BYTES = 12;

export function importIO(m: ProgramBuilder) {
  const fd = (name: string) => m.importFunction('wasi_snapshot_preview1', name,
    ['i32', 'i32', 'i32', 'i32'], ['i32']);
  return { read: fd('fd_read'), write: fd('fd_write') };
}

interface Buffers { input: number; inputBytes: number; output: number; outputBytes: number }

/** The WASI host can return a partial transfer. Carry the suffix in two block
 * parameters. Never call the kernel on a truncated image or spin at EOF. */
export function emitIO(m: ProgramBuilder, io: ReturnType<typeof importIO>, filter: number, buffers: Buffers) {
  const start = m.declare('_start', [], []);
  m.define(start, b => {
    const c = new MidControl(b);
    const i = (n: number) => b['i32.const'](n | 0);
    const fail = c.label('ioError');
    function transfer(func: number, fd: number, address: number, length: number) {
      const loop = c.label('transfer', ['i32', 'i32']);
      const done = c.label('complete');
      c.goto(loop, i(address), i(length));
      const [at, left] = c.bind(loop);
      b['i32.store'](i(0), at, { offset: 0, align: 2 });
      b['i32.store'](i(0), left, { offset: 4, align: 2 });
      const errno = b.call(i(fd), i(0), i(1), i(8), { func, ty: 'i32' });
      c.branchOut(errno, fail);
      const n = b['i32.load'](i(0), { offset: 8, align: 2 });
      c.branchOut(b['i32.eqz'](n), fail);
      c.branchOut(b['i32.gt_u'](n, left), fail);
      c.branchOut(b['i32.eq'](n, left), done);
      c.goto(loop, b['i32.add'](at, n), b['i32.sub'](left, n));
      c.bind(done);
    }
    transfer(io.read, 0, buffers.input, buffers.inputBytes);
    b.call({ func: filter, ty: '' });
    transfer(io.write, 1, buffers.output, buffers.outputBytes);
    c.ret();
    c.bind(fail);
    b.unreachable();
  });
  m.exportFunction('_start', start);
}
