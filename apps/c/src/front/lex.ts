// lex.ts — the lexer: source text to preprocessing tokens (C11 6.4). Translation phases 1–3: line splices (`\` at the
// end of a line) are removed, comments become a space, and the text is split into pp-tokens. Each token keeps its
// position (of its first character, in the physical file), whether whitespace precedes it, and whether it is the first
// token of its line (which is what makes a `#` a directive). Digraphs are read as the punctuators they stand for.

import { fail } from '../diag.ts';
import type { Pos } from '../diag.ts';

export type TokKind = 'id' | 'num' | 'char' | 'str' | 'punct' | 'other' | 'eof' | 'placemarker';

export interface Token {
  kind: TokKind;
  text: string;
  file: string;
  line: number;
  col: number;
  /** whitespace (or a comment) precedes the token */
  space: boolean;
  /** the first token of a line */
  bol: boolean;
  /** the macro names whose expansion produced this token (the preprocessor's hide set) */
  hide: Set<string> | null;
  /** an identifier that must not be expanded again (it was not expanded when it could have been) */
  noexpand?: boolean;
  /** the `#pragma pack` value in effect where the token was read (absent: none, the natural alignments) */
  pack?: number;
}

const PUNCTS = [
  '%:%:', '...', '<<=', '>>=',
  '->', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '*=', '/=', '%=', '+=', '-=', '&=', '^=', '|=', '##',
  '<:', ':>', '<%', '%>', '%:',
  '[', ']', '(', ')', '{', '}', '.', '&', '*', '+', '-', '~', '!', '/', '%', '<', '>', '^', '|', '?', ':', ';', '=', ',', '#',
];
const DIGRAPHS: Record<string, string> = { '<:': '[', ':>': ']', '<%': '{', '%>': '}', '%:': '#', '%:%:': '##' };

const isIdStart = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$' || c > '\x7f';
const isIdChar = (c: string) => isIdStart(c) || (c >= '0' && c <= '9');
const isDigit = (c: string) => c >= '0' && c <= '9';

/** Tokenize one file. The result ends with an 'eof' token. */
export function lex(text: string, file: string): Token[] {
  // phase 2: remove line splices, keeping each remaining character's physical position
  const chars: string[] = [];
  const lines: number[] = [];
  const cols: number[] = [];
  let line = 1,
    col = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') {
      let j = i + 1;
      if (text[j] === '\r') j++;
      if (text[j] === '\n') {
        i = j;
        line++;
        col = 1;
        continue;
      }
    }
    if (c === '\r') {
      if (text[i + 1] === '\n') continue; // CRLF: the \n is the newline
      chars.push('\n');
      lines.push(line);
      cols.push(col);
      line++;
      col = 1;
      continue;
    }
    chars.push(c);
    lines.push(line);
    cols.push(col);
    if (c === '\n') {
      line++;
      col = 1;
    } else col++;
  }
  const n = chars.length;
  const at = (i: number) => (i < n ? chars[i] : '');
  const out: Token[] = [];
  let space = false,
    bol = true;
  let i = 0;
  const pos = (k: number): Pos => ({ file, line: lines[k] ?? line, col: cols[k] ?? col });
  const push = (kind: TokKind, start: number, end: number, textOverride?: string) => {
    out.push({
      kind,
      text: textOverride ?? chars.slice(start, end).join(''),
      file,
      line: lines[start],
      col: cols[start],
      space,
      bol,
      hide: null,
    });
    space = false;
    bol = false;
  };
  while (i < n) {
    const c = chars[i];
    if (c === '\n') {
      bol = true;
      space = false;
      i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\f' || c === '\v') {
      space = true;
      i++;
      continue;
    }
    if (c === '/' && at(i + 1) === '/') {
      while (i < n && chars[i] !== '\n') i++;
      space = true;
      continue;
    }
    if (c === '/' && at(i + 1) === '*') {
      const start = i;
      i += 2;
      while (i < n && !(chars[i] === '*' && at(i + 1) === '/')) i++;
      if (i >= n) fail(pos(start), 'unterminated comment');
      i += 2;
      space = true;
      continue;
    }
    const start = i;
    // pp-number: a digit, or . followed by a digit, then [0-9a-zA-Z_.] and e+ e- E+ E- p+ p- P+ P-
    if (isDigit(c) || (c === '.' && isDigit(at(i + 1)))) {
      i++;
      for (;;) {
        const d = at(i);
        if ((d === '+' || d === '-') && /[eEpP]/.test(at(i - 1))) i++;
        else if (d !== '' && (isIdChar(d) || d === '.')) i++;
        else break;
      }
      push('num', start, i);
      continue;
    }
    // character constants and string literals, with their prefixes
    let pre = 0;
    if (c === 'u' && at(i + 1) === '8' && at(i + 2) === '"') pre = 2;
    else if ((c === 'L' || c === 'u' || c === 'U') && (at(i + 1) === '"' || at(i + 1) === "'")) pre = 1;
    const q = at(i + pre);
    if (q === '"' || q === "'") {
      let j = i + pre + 1;
      while (j < n && chars[j] !== q && chars[j] !== '\n') {
        if (chars[j] === '\\') j++;
        j++;
      }
      if (j < n && chars[j] === q) {
        i = j + 1;
        push(q === '"' ? 'str' : 'char', start, i);
        continue;
      }
      // no closing quote on the line: the quote is a token of its own (C11 6.4p3 leaves it undefined; as in GCC, it is
      // an error only where the preprocessor's output reaches the parser, not in a skipped group or an #error line:
      // wasi-libc's wasip1.h has `#error … doesn't …` under an #ifndef that is not taken)
      if (pre) {
        i += pre;
        push('id', start, i);
      }
      const at0 = i;
      i++;
      push('other', at0, i);
      continue;
    }
    if (isIdStart(c)) {
      while (i < n && isIdChar(chars[i])) i++;
      push('id', start, i);
      continue;
    }
    let p = '';
    for (const cand of PUNCTS) {
      let ok = true;
      for (let k = 0; k < cand.length; k++)
        if (at(i + k) !== cand[k]) {
          ok = false;
          break;
        }
      if (ok) {
        p = cand;
        break;
      }
    }
    if (p) {
      // `<::` is `<` `::` only in C++; in C, `<:` is a digraph
      i += p.length;
      push('punct', start, i, DIGRAPHS[p] ?? p);
      continue;
    }
    i++;
    push('other', start, i);
  }
  out.push({ kind: 'eof', text: '', file, line, col, space, bol: true, hide: null });
  return out;
}

/** the spelling of a token list, with a space where the source had whitespace (for `#` and -E) */
export function spell(toks: readonly Token[]): string {
  let s = '';
  toks.forEach((t, k) => {
    if (k > 0 && t.space) s += ' ';
    s += t.text;
  });
  return s;
}

/** re-lex a string as exactly one token (for `##`); null if it is not one token */
export function relexOne(text: string, like: Token): Token | null {
  if (text === '') return null;
  const toks = lex(text, like.file);
  if (toks.length !== 2) return null;
  const t = toks[0];
  return { ...t, file: like.file, line: like.line, col: like.col, space: like.space, bol: false, hide: like.hide };
}
