// fold.ts — generated programs are read by people, so their lines
// are kept short. A statement that is too long is broken where its
// nesting is shallowest: after a comma, or before an operator.

export const COLUMNS = 66;

// what binds loosest is broken first
const LOOSE: Record<string, number> = {
  '?': 0, ':': 0, '||': 0.1, '&&': 0.2, '===': 0.3, '==': 0.3,
  '<': 0.3, '<=': 0.3, '+': 0.4, '-': 0.4, '*': 0.6, '/': 0.6,
};

/**
 * the best place to break a line, as the index of a space, or -1
 */
function place(line: string, from: number, room: number): number {
  let depth = 0;
  let quote = '';
  let best = -1;
  let least = Infinity;
  for (let i = from; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = '';
      continue;
    }
    if (c === "'") quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    if (c !== ' ') continue;
    if (i > room && best >= 0) break;
    const op = /^ ([-+*/<>=!&|?:]{1,3}) /.exec(
      line.slice(i, i + 5)
    );
    let cost = Infinity;
    if (line[i - 1] === ',') cost = depth;
    else if (op && op[1] in LOOSE) cost = depth + LOOSE[op[1]];
    else if (line[i - 1] === '=') cost = depth + 0.5;
    if (cost <= least) {
      least = cost;
      best = i;
    }
  }
  return best;
}

/** one statement as lines of at most `room` columns */
export function fold(line: string, room = COLUMNS): string[] {
  const pad = line.match(/^ */)![0];
  const out: string[] = [];
  let rest = line;
  while (rest.length > room) {
    const start = rest.match(/^ */)![0].length + 1;
    const at = place(rest, start, room);
    if (at < 0) break;
    out.push(rest.slice(0, at));
    rest = `${pad}  ${rest.slice(at + 1)}`;
  }
  return [...out, rest];
}

/** short statements side by side, as many as a line holds */
export function pack(pad: string, items: string[], room = COLUMNS) {
  const out: string[] = [];
  for (const x of items) {
    const last = out[out.length - 1];
    if (last && last.length + 1 + x.length <= room)
      out[out.length - 1] = `${last} ${x}`;
    else out.push(...fold(pad + x, room));
  }
  return out;
}

/** open a, b, c close: on one line, or with a line for each item */
export function list(
  open: string,
  items: string[],
  close: string,
  room = COLUMNS
): string[] {
  const one = `${open}${items.join(', ')}${close}`;
  if (one.length <= room) return [one];
  const pad = open.match(/^ */)![0];
  return [
    open.trimEnd(),
    ...items.flatMap((x) => fold(`${pad}  ${x},`, room)),
    pad + close.trimStart(),
  ];
}
