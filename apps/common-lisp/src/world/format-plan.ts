import { tk } from '@go-go-golems/compiler-toolkit';
import { upcase, upperText } from './characters.ts';
import { fault } from './faults.ts';

/** UTF-16 offsets like a reader occurrence. A quoted parameter is one scalar. */
type Span = { start: number, end: number };
export type Parameter = { kind: 'number', value: bigint } | { kind: 'character', value: string }
  | { kind: 'argument' | 'remaining' | 'omitted' };
type Literal = Span & { kind: 'literal', text: string };
export type Directive = Span & {
  kind: 'directive', code: string, parameters: Parameter[], colon: boolean, at: boolean, name?: string
};
export type Block = Span & {
  kind: 'iterate' | 'choose' | 'case' | 'justify' | 'logical',
  open: Directive, clauses: FormatOp[][], separators: Directive[], close: Directive
};
export type FormatOp = Literal | Directive | Block;
export type FormatPlan = { control: string, body: FormatOp[] };

type Token = Literal | Directive;
const pairs = new Map([['[', ']'], ['{', '}'], ['(', ')'], ['<', '>']]);
const invalid = (start: number, reason: string): never => fault('FORMAT at ' + start + ': ' + reason);

function scan(control: string) {
  const tokens: Token[] = [];
  let pos = 0;
  function take(start: number) {
    const point = control.codePointAt(pos) ?? invalid(start, 'incomplete directive');
    const char = String.fromCodePoint(point);
    pos += char.length;
    return char;
  }
  while (pos < control.length) {
    const start = pos;
    if (control[pos++] !== '~') {
      const next = control.indexOf('~', pos);
      pos = next < 0 ? control.length : next;
      tokens.push({ kind: 'literal', start, end: pos, text: control.slice(start, pos) });
      continue;
    }
    const parameters: Parameter[] = [];
    for (;;) {
      const c = control.charAt(pos);
      if (c === '#' || c === 'v' || c === 'V') {
        parameters.push({ kind: c === '#' ? 'remaining' : 'argument' });
        pos++;
      } else if (c === "'") {
        pos++;
        parameters.push({ kind: 'character', value: take(start) });
      } else if (/[+\-0-9]/.test(c)) {
        const first = pos;
        if (c === '+' || c === '-') pos++;
        if (!/\d/.test(control.charAt(pos))) invalid(start, 'expected a decimal parameter');
        while (/\d/.test(control.charAt(pos))) pos++;
        parameters.push({ kind: 'number', value: BigInt(control.slice(first, pos)) });
      } else if (c === ',') parameters.push({ kind: 'omitted' });
      else break;
      if (control[pos] !== ',') break;
      pos++;
    }
    let at = false, colon = false;
    while (control[pos] === '@' || control[pos] === ':') {
      if (control[pos++] === '@') at = true;
      else colon = true;
    }
    const code = upcase(take(start));
    if (!'ASWCDXOBRFEG$P~%&|TI_*^?()[]{}<>;/\n'.includes(code)) invalid(start, 'unknown directive ~' + code);
    const op: Directive = { kind: 'directive', start, end: pos, code, parameters, colon, at };
    if (code === '/') {
      const slash = control.indexOf('/', pos);
      if (slash < 0) invalid(start, 'unterminated callback name');
      op.name = upperText(control.slice(pos, slash));
      pos = slash + 1;
    } else if (code === '\n' && !colon) {
      while (/[ \t\r\f]/.test(control.charAt(pos))) pos++;
    }
    op.end = pos;
    tokens.push(op);
  }
  return tokens;
}

/** ~:@> inserts ~:_ at the end of each run of blanks in the body.
 * Rewrite only fresh clause arrays. Tokens remain available for inspection.
 * Iteration and choice write into this same block, nested logical blocks
 * and separately captured fields have their own layout. */
function insertFill(body: FormatOp[]) {
  const pending = [body];
  while (pending.length) {
    const clause = pending.pop()!;
    for (const op of clause.splice(0)) {
      if (op.kind !== 'literal') {
        if (op.kind === 'choose' || op.kind === 'iterate')
          for (const branch of op.clauses) pending.push(branch);
        clause.push(op);
        continue;
      }
      const previous = clause[clause.length - 1];
      let pos = 0;
      for (let i = 0; i < op.text.length;) {
        if (op.text[i] !== ' ') { i++; continue; }
        const start = i;
        while (op.text[i] === ' ') i++;
        if (!start && previous?.kind === 'directive' && previous.code === '\n') continue;
        const end = op.start + i;
        clause.push({ kind: 'literal', start: op.start + pos, end, text: op.text.slice(pos, i) });
        clause.push({ kind: 'directive', start: end, end, code: '_', parameters: [], colon: true, at: false });
        pos = i;
      }
      if (!pos) clause.push(op);
      else if (pos < op.text.length)
        clause.push({ kind: 'literal', start: op.start + pos, end: op.end, text: op.text.slice(pos) });
    }
  }
}

function structure(tokens: Token[]) {
  const body: FormatOp[] = [];
  type Frame = Pick<Block, 'open' | 'clauses' | 'separators'> & { parent: FormatOp[] };
  const stack: Frame[] = [];
  let current = body;
  let layout = -1, prefix = false;
  for (const op of tokens) {
    if (op.kind === 'literal') { current.push(op); continue; }
    // Layout inside justification, or anywhere in a control using a
    // justification overflow prefix, is ambiguous (CLHS 22.3.5.2).
    if ('WI_'.includes(op.code) || (op.colon && 'T>'.includes(op.code))) layout = op.start;
    const frame = stack[stack.length - 1];
    if (pairs.has(op.code)) {
      const parent = current;
      current = [];
      stack.push({ open: op, clauses: [current], separators: [], parent });
    } else if (op.code === ';') {
      if (!frame || !'[<'.includes(frame.open.code)) invalid(op.start, 'unexpected separator');
      frame.separators.push(op);
      frame.clauses.push(current = []);
    } else if (')}]>'.includes(op.code)) {
      if (!frame || pairs.get(frame.open.code) !== op.code) invalid(op.start, 'unexpected ~' + op.code);
      stack.pop();
      const { open, clauses, separators } = frame;
      const kind = op.code === ')' ? 'case' : op.code === '}' ? 'iterate'
        : op.code === ']' ? 'choose' : op.colon ? 'logical' : 'justify';
      if (kind === 'justify') {
        if (layout > open.start) invalid(layout, 'pretty printing directive inside justification');
        if (separators[0]?.colon) prefix = true;
      }
      if (kind === 'logical') {
        if (clauses.length > 3) invalid(op.start, 'too many logical block clauses');
        const affixes = clauses.length > 1 ? [clauses[0], clauses[2] ?? []] : [];
        for (const clause of affixes) for (const item of clause)
          if (item.kind !== 'literal') invalid(item.start, 'expected literal logical block affix');
        if (op.at) insertFill(clauses[clauses.length === 1 ? 0 : 1]);
      }
      current = frame.parent;
      current.push({ kind, start: open.start, end: op.end, open, clauses, separators, close: op });
    } else current.push(op);
  }
  if (stack.length) {
    const { open } = stack.pop()!;
    invalid(open.start, 'missing ~' + pairs.get(open.code));
  }
  if (prefix && layout >= 0) invalid(layout, 'incompatible justification prefix and pretty printing');
  return body;
}

/** A fresh pure graph can be inspected or extended without consuming arguments. */
export function formatCompiler(control: string) {
  const graph = tk.graph('Common Lisp FORMAT')
    .doc({ summary: 'Compile a FORMAT control string without consulting a live Lisp image.' })
    .node('control', () => control)
    .node('tokens', ['control'], scan)
    .node('plan', ['control', 'tokens'], (source, tokens): FormatPlan => ({ control: source, body: structure(tokens) }));
  graph.stages().get('control').doc({ summary: 'The original string. Offsets are UTF-16 code units.' });
  graph.stages().get('tokens').doc({ summary: 'Directives retain V, #, omitted arguments and both modifier flags.' });
  graph.stages().get('plan').output('FormatPlan').doc({ summary: 'Matched clauses. Implicit fill breaks use zero-width directive spans. Rendering reads live bindings.' });
  return graph;
}
