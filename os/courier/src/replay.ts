// Portable request boundary shared by the worker and detached replay clients.
import type { Guest } from '@go-go-golems/ctk-continuations';
import type { Open } from './engine.ts';
import type { Home } from './home.ts';
import { Process } from './process.ts';
import type { Request } from './process.ts';
import { touches } from './services.ts';
import type { Answer, Call } from './services.ts';
import { pack } from './wire.ts';

export { Process };
export { changedMemory, decode } from './image.ts';
export { services } from './services.ts';
export { web } from './web.ts';
export { pack, unpack } from './wire.ts';

/** the request with the guest's bytes it names */
export function outgoing(p: Process, { op, args }: Request): Call {
  if (op === 'os.read') p.checkRange(args[1] as number, args[2] as number);
  const range = touches[op]?.sends?.(args as number[]);
  return { op, args: [...args], data: range ? p.read(...range) : new Uint8Array(0) };
}

export function deliver(p: Process, request: Request, answer: Answer) {
  const to = touches[request.op]?.fills?.(request.args as number[]);
  if (answer.data?.length && to !== undefined) p.write(to, answer.data);
  p.reply(answer.results);
}

/** No channel or service exists in this path. It returns a passive description. */
export function inspect(guest: Guest, open: Open, history: ReturnType<Home['history']>) {
  if (!history.image) throw new Error('inspection needs a saved image');
  const p = Process.thaw(guest, open, history.image);
  try {
    while (p.request && p.request.n <= history.through) {
      const record = history.performed[p.request.n];
      if (!record || pack(record.call) !== pack(outgoing(p, p.request))) throw new Error('recorded request differs');
      deliver(p, p.request, record.answer);
    }
    return { request: p.request, results: p.results };
  } finally {
    p.close();
  }
}
