// law.ts — the law of a device: its currents, as formulas of the
// voltages at its ends. A law is written as text, in one of two
// syntaxes (infix.ts, scheme.ts). Both give this tree, and nothing
// after the parsers can tell which one it was.
//
// A device has three ends, and here they are always called
//
//   a, b   the ends that the main current flows between
//   g      the control
//
// whatever names the text gives them. A law is plain data: it can
// be printed, compared and sent to a worker.

export interface At {
  line: number;
  col: number;
}

export type Expr = { at: At } & (
  | { is: 'number'; value: number }
  | { is: 'name'; name: string }
  // operators too: +, -, *, /, ^, <, <= and if
  | { is: 'call'; f: string; args: Expr[] }
);

export type Item = { at: At } & (
  | { is: 'value'; name: string; value: Expr }
  | { is: 'function'; name: string; args: string[]; value: Expr }
  | { is: 'current'; from: string; to: string; value: Expr }
);

export interface Param {
  name: string;
  /** what it is, for messages and controls */
  what: string;
  at: At;
}

/**
 * how far one step of Newton's method may go: `junction` for a
 * current that grows by a factor of e every few millivolts, `plate`
 * for the voltage of a tube, `full` for no limit
 */
export const STEPS = ['junction', 'plate', 'full'] as const;
export type Steps = (typeof STEPS)[number];

export interface Law {
  /** its name, and the kind of the parts that follow it */
  kind: string;
  title: string;
  ends: [a: string, b: string, g: string];
  params: Param[];
  /** in the order of the text: each sees what stands above it */
  items: Item[];
  /**
   * voltages from the control to b and to a at which such a part
   * works. A pivot is tried at them. Empty: general ones
   */
  trials: [number, number][];
  steps: Steps;
}

/** what a parser hands over: check.ts makes a law of it */
export interface Draft extends Omit<Law, 'steps'> {
  at: At;
  steps: { name: string; at: At } | null;
  endsAt: At;
}

export class LawError extends Error {
  declare line: number;
  declare col: number;
  constructor(at: At, message: string) {
    super(`${at.line}:${at.col}: ${message}`);
    this.name = 'LawError';
    this.line = at.line;
    this.col = at.col;
  }
}

export function fail(at: At, message: string): never {
  throw new LawError(at, message);
}

export interface Token {
  text: string;
  at: At;
}

export const NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
export const NAME = /^[A-Za-z_]\w*$/;

/**
 * the tokens of a text and one more for its end, with no text. The
 * pattern has a group for a token and matches space and comments
 * without it
 */
export function tokens(text: string, pattern: RegExp): Token[] {
  const out: Token[] = [];
  let line = 1;
  let start = 0;
  let pos = 0;
  while (pos < text.length) {
    const at = { line, col: pos - start + 1 };
    pattern.lastIndex = pos;
    const m = pattern.exec(text);
    if (!m) return fail(at, `\`${text[pos]}\` has no meaning here`);
    if (m[1] !== undefined) out.push({ text: m[1], at });
    for (let i = pos; i < pattern.lastIndex; i++)
      if (text[i] === '\n') {
        line++;
        start = i + 1;
      }
    pos = pattern.lastIndex;
  }
  out.push({ text: '', at: { line, col: pos - start + 1 } });
  return out;
}

/** a token as a message shows it */
export const shown = (t: Token): string =>
  t.text ? `\`${t.text}\`` : 'the end of the text';

/** a number from the text. A sign is an operation of its own */
export function number(t: Token): number {
  const x = Number(t.text);
  return Number.isFinite(x) ? x : fail(t.at, `${t.text} is too large`);
}
