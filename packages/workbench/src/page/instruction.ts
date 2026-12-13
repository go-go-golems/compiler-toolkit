import { changedTokens, tokens } from '../compare.ts';
import { highlight } from './md.ts';
import { esc } from './ui.ts';
import type { LineageRow } from '../adapter.ts';

// Presentation only. Custom printers may use arbitrary syntax. Only align
// ordinary toolkit value lines, leaving the raw text for diffs and copying.
const instruction = /^(\s*)(?:(%[\w.$-]+\s+=\s+))?([a-zA-Z_][\w.$-]*)(?=\s|$)(.*)$/;

function opcode(op: string, changed = false): string {
  const kind = /(^|[_.])(call|invoke|helper|runtime_call|tailcall)/.test(op) ? 'call'
    : /^(br|branch|jump|ret|return|switch|throw|trap|unreachable)([_.]|$)/.test(op) ? 'control'
    : /(^|[_.])(load|store|alloc|mem|stack)/.test(op) ? 'memory'
    : /(^|[_.])const/.test(op) ? 'constant' : 'value';
  return `<b class="ir-op ir-${kind}${changed ? ' ir-new' : ''}">${esc(op)}</b>`;
}
export const opcodeOf = (line: string): string => instruction.exec(line)?.[3] ?? '';
export const opcodeHtml = (line: string): string => opcode(opcodeOf(line));

/** what to point out in a line */
export interface Emphasis {
  /** the followed value's ref */
  ref?: string;
  /** which operand tokens changed, and whether the operation did */
  args?: boolean[];
  op?: boolean;
}

/** the parts of two versions of an instruction that differ, for each version */
export function instructionChanges(a: string, b: string, renamed: Map<string, string>): { a: Emphasis; b: Emphasis } {
  const A = instruction.exec(a);
  const B = instruction.exec(b);
  if (!A || !B) return { a: {}, b: {} };
  const d = changedTokens(tokens(A[4]), tokens(B[4]), renamed);
  const op = A[3] !== B[3];
  return { a: { args: d.a, op }, b: { args: d.b, op } };
}

function operandsHtml(text: string, e: Emphasis): string {
  if (!e.ref && !e.args) return highlight(text, 'ir');
  return tokens(text).map((t, i) => {
    const cls = `${e.ref && t === e.ref ? 'ir-ref' : ''}${e.args?.[i] ? ' ir-new' : ''}`.trim();
    const html = highlight(t, 'ir');
    return cls ? `<span class="${cls}">${html}</span>` : html;
  }).join('');
}

/** Measure the actual function so wide opcodes line up without clipping. */
export function instructionListing(lines: string[]) {
  let resultWidth = 0, opWidth = 0;
  for (const line of lines) {
    if (!line.startsWith('    ')) continue;
    const m = instruction.exec(line);
    if (!m) continue;
    resultWidth = Math.max(resultWidth, (m[2] ?? '').length);
    opWidth = Math.max(opWidth, m[3].length);
  }
  return (line: string, e: Emphasis = {}): string => {
    const m = line.startsWith('    ') && instruction.exec(line);
    if (!m) return highlight(line, 'ir');
    const [, indent, result = '', op, rest] = m;
    const own = !!e.ref && result.startsWith(e.ref + ' ');
    return indent + `<span class="ir-result${own ? ' ir-ref' : ''}" style="width:${resultWidth}ch">${esc(result)}</span>` +
      `<span class="ir-mnemonic" style="width:${opWidth}ch">${opcode(op, e.op)}</span>` +
      `<span class="ir-args">${operandsHtml(rest, e)}</span>`;
  };
}

/** one instruction outside a listing */
export const instructionHtml = (line: string, e: Emphasis = {}): string => {
  const m = instruction.exec(line.trim());
  return m ? `${esc(m[2] ?? '')}${opcode(m[3], e.op)}${operandsHtml(m[4], e)}` : highlight(line.trim(), 'ir');
};

/** Show only recorded origins, in source-to-current order. No matching by value number. */
export function operationTrail(rows: LineageRow[]): string {
  const parts: string[] = [];
  for (const row of rows) {
    if (row.ir === 'source') continue;
    const m = instruction.exec(row.text);
    if (m) parts.push(`<span title="${esc(row.text)}">${esc(row.ir)} ${opcode(m[3])}</span>`);
  }
  return parts.length > 1 ? `<div class="ir-trail">${parts.reverse().join(' → ')}</div>` : '';
}
