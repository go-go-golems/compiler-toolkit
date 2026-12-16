import { repeat, tabSpaces, width } from './format-numbers.ts';

export type BreakKind = 'LINEAR' | 'FILL' | 'MISER' | 'MANDATORY';
export type TabKind = 'LINE' | 'LINE-RELATIVE' | 'SECTION' | 'SECTION-RELATIVE';
export type Layout = { margin: number, lines: number, miser: number };
type Mark =
  | { kind: 'open', prefix: string, suffix: string, perLine: boolean, size: number }
  | { kind: 'close' }
  | { kind: 'keep' }
  | { kind: 'line', mode: BreakKind, size: number }
  | { kind: 'tab', mode: TabKind, target: number, step: number }
  | { kind: 'indent', current: boolean, amount: number }
  | { kind: 'text', text: string };

type Frame = {
  group: Extract<Mark, { kind: 'open' }>, base: number, section: number, indent: number,
  prefix: string, split: boolean, miser: boolean, sinceBreak: number
};

/** Build one tape of writes. The reverse traversal computes the flat length
 * to the end of each block and the following section for each fill break.
 * Nested blocks are counted once. No measurement calls back into Lisp. */
export class LayoutTape {
  private readonly marks: Mark[] = [];
  private readonly suffixes: string[] = [];
  private readonly fields: (() => void)[] = [];

  private readonly write: (s: string) => void;
  constructor(write: (s: string) => void) { this.write = write; }

  /** A method can expose a repeated object only after its first print.
   * Fill the prefix before computing section widths, including indentation. */
  reserve() {
    const mark = { kind: 'text' as const, text: '' };
    this.marks.push(mark);
    return (text: string) => { mark.text = text; };
  }
  /** A later reference may insert #n= into a field already written by
   * FORMAT. Recompute only its padding, inner fields first. */
  padded(write: () => void, pad: (size: number) => string, left: boolean) {
    const before = left && this.reserve();
    const start = this.marks.length;
    write();
    const end = this.marks.length;
    const fill = before || this.reserve();
    const measure = () => {
      let size = 0;
      for (let i = start; i < end; i++) {
        const m = this.marks[i];
        if (m.kind === 'text') size += width(m.text);
      }
      return pad(size);
    };
    // Advance the intercepted column for subsequent directives while
    // keeping the padding itself in the reserved position.
    const value = measure(), length = this.marks.length;
    this.write(value);
    this.marks.length = length;
    fill(value);
    this.fields.push(() => fill(measure()));
  }
  text(text: string) { this.marks.push({ kind: 'text', text }); }
  keepSpaces() { this.marks.push({ kind: 'keep' }); }
  open(prefix: string, suffix: string, perLine = false) {
    // Record affixes through the same stream as other text. This advances
    // its intercepted column before Lisp callbacks can observe it.
    this.write(prefix);
    this.suffixes.push(suffix);
    this.marks.push({ kind: 'open', prefix, suffix, perLine, size: 0 });
  }
  close() {
    this.write(this.suffixes.pop()!);
    this.marks.push({ kind: 'close' });
  }
  line(mode: BreakKind) { this.marks.push({ kind: 'line', mode, size: 0 }); }
  indent(current: boolean, amount: number) { this.marks.push({ kind: 'indent', current, amount }); }
  tab(mode: TabKind, target: number, step: number) { this.marks.push({ kind: 'tab', mode, target, step }); }

  private measure() {
    const stack: { group: number, section: number }[] = [];
    let group = 0, section = 0;
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i];
      let extent = 0;
      switch (m.kind) {
        case 'close':
          stack.push({ group, section });
          group = section = 0;
          break;
        case 'open': {
          m.size = group;
          extent = m.size;
          const parent = stack.pop()!;
          group = parent.group;
          section = parent.section;
          break;
        }
        case 'line':
          m.size = section;
          section = 0;
          if (m.mode === 'MANDATORY') group = Infinity;
          break;
        case 'tab': extent = m.target; break;
        case 'text': extent = m.text.includes('\n') ? Infinity : width(m.text); break;
      }
      group += extent;
      section += extent;
    }
  }

  render(layout: Layout, column: number, emit: (text: string) => void) {
    for (const fill of this.fields) fill();
    this.measure();
    const stack: Frame[] = [];
    let frame: Frame | undefined, spaces = 0, lines = 1;
    const put = (s: string) => {
      if (!s.length) return;
      column += width(s);
      const trailing = s.length - s.trimEnd().length;
      let n = 0;
      while (n < trailing && s[s.length - n - 1] === ' ') n++;
      if (n < s.length) {
        emit(repeat(' ', spaces) + s.slice(0, s.length - n));
        spaces = 0;
      }
      spaces += n;
    };
    const newline = (explicit: boolean) => {
      if (lines >= layout.lines) {
        spaces = 0;
        emit(' ..');
        for (let i = stack.length - 1; i >= 0; i--) emit(stack[i].group.suffix);
        return false;
      }
      emit((explicit ? repeat(' ', spaces) : '') + '\n');
      spaces = column = 0;
      lines++;
      if (frame) {
        put(frame.prefix);
        if (!explicit) put(repeat(' ', frame.indent - column));
      }
      return true;
    };
    for (const m of this.marks) {
      if (m.kind === 'text') {
        const pieces = m.text.split('\n');
        for (const [i, piece] of pieces.entries()) {
          if (i && !newline(true)) return;
          put(piece);
        }
      } else if (m.kind === 'keep') {
        // Already measured and counted by put. Subsequent separator spaces
        // can still be dropped by a taken conditional break.
        if (spaces) emit(repeat(' ', spaces));
        spaces = 0;
      } else if (m.kind === 'open') {
        let prefix = frame?.prefix ?? '';
        if (m.perLine) prefix += repeat(' ', column - width(prefix) - width(m.prefix)) + m.prefix;
        const split = column + m.size > layout.margin || !Number.isFinite(m.size);
        stack.push({ group: m, prefix, base: column, section: column, indent: column,
          split, miser: layout.margin - column <= layout.miser, sinceBreak: lines });
        frame = stack[stack.length - 1];
      } else if (m.kind === 'close') {
        stack.pop();
        frame = stack[stack.length - 1];
      } else if (frame) {
        if (m.kind === 'line') {
          const split = m.mode === 'MANDATORY' || (m.mode === 'FILL'
            ? column + m.size > layout.margin || lines !== frame.sinceBreak || (frame.split && frame.miser)
            : frame.split && (m.mode === 'LINEAR' || frame.miser));
          if (split && !newline(false)) return;
          frame.section = column;
          frame.sinceBreak = lines;
        } else if (m.kind === 'indent') {
          if (!frame.miser) frame.indent = (m.current ? column : frame.base) + m.amount;
        } else {
          const origin = m.mode.startsWith('SECTION') ? frame.section : 0;
          put(repeat(' ', tabSpaces(column - origin, m.target, m.step, m.mode.endsWith('RELATIVE'))));
        }
      }
    }
    if (spaces) emit(repeat(' ', spaces));
  }
}
