import type { Word } from './heap.ts';
import { FileCursor, type OpenFile } from './stream-file.ts';
import type { Port, State } from './streams.ts';
import { textCursor } from './text-cursor.ts';
import { flag, id, list, oneOf, optional, row, text, value, vector, type Read, type Ref } from './wire.ts';

const header = row({ key: value, open: flag, column: id, last: optional(text) });
const input = row({ string: value, start: id, end: id, at: id });
const output = row({ chars: list(text), at: id, element: oneOf('NIL', 'CHARACTER') });
const terminal = row({ chunk: text, replay: optional(text) });
const sink = oneOf('output', 'error');
const group = list(value);
const pair = row({ input: value, output: value, replay: flag });
const file = row<Omit<OpenFile, 'handle'>>({
  element: value, external: value, bytes: id, signed: flag,
  path: value, truename: value, input: flag, output: flag, append: flag,
});

export function saveStream(key: Word, state: State, ref: Ref) {
  const { port: p, open, column, last } = state;
  if (state.intercept) throw Error('cannot save an active output capture');
  function payload() {
    switch (p.kind) {
      case 'source':
        if (open) throw Error('cannot save an active source reader');
        return null;
      case 'file':
        if (open) throw Error('cannot save an open file stream');
        return file.write(p.cursor.file, ref);
      case 'terminal': return terminal.write({ chunk: p.chunk.remaining(), replay: p.replay }, ref);
      case 'input': return input.write(p, ref);
      case 'output': return output.write(p, ref);
      case 'append': return ref(p.string);
      case 'sink': return p.channel;
      case 'synonym': return ref(p.symbol);
      case 'broadcast': return group.write(p.streams, ref);
      // Completed constituents are no longer traced by the collector.
      case 'concatenated': return group.write(p.streams.slice(p.index), ref);
      case 'two-way': case 'echo': return pair.write(p, ref);
    }
  }
  return [header.write({ key, open, column, last }, ref), p.kind, payload()];
}

function closed(): never { throw Error('stream is closed'); }
const closedHandle = { read: closed, write: closed, size: closed, finish: closed, close: closed };

export function loadStream(data: unknown, read: Read) {
  const [head, kind, body] = vector(data, 3);
  const { key, ...settings } = header.read(head, read);
  function decode(): Port {
    switch (kind) {
      case 'source':
        if (settings.open || body !== null) throw Error('invalid source reader in image');
        return { kind, cursor: textCursor('') };
      case 'file': {
        // PATHNAME and TRUENAME remain observable after CLOSE. No host file
        // is opened, and an append cursor must not query its former size.
        if (settings.open) throw Error('open file in image');
        const info = file.read(body, read);
        const cursor = new FileCursor(key, { ...info, append: false, handle: closedHandle });
        cursor.file.append = info.append;
        return { kind, cursor };
      }
      case 'terminal': {
        const { chunk, replay } = terminal.read(body, read);
        return { kind, chunk: textCursor(chunk), replay };
      }
      case 'input': {
        const p = input.read(body, read);
        if (p.start > p.at || p.at > p.end) throw Error('invalid input stream position in image');
        return { kind, ...p };
      }
      case 'output': {
        const p = output.read(body, read);
        if (settings.open && p.at > p.chars.length) throw Error('invalid output stream position in image');
        return { kind, ...p };
      }
      case 'append': return { kind, string: value.read(body, read) };
      case 'sink': return { kind, channel: sink.read(body, read) };
      case 'synonym': return { kind, symbol: value.read(body, read) };
      case 'broadcast': return { kind, streams: group.read(body, read) };
      case 'concatenated': return { kind, streams: group.read(body, read), index: 0 };
      case 'two-way': case 'echo': return { kind, ...pair.read(body, read) };
      default: throw Error('unknown stream kind in image');
    }
  }
  return { key, state: { ...settings, port: decode() } };
}
