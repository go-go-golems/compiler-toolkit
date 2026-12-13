import { highlight } from './md.ts';
import { esc } from './ui.ts';
import type { LineageRow } from '../adapter.ts';

// Presentation only. Custom printers may use arbitrary syntax. Only align
// ordinary toolkit value lines, leaving the raw text for diffs and copying.
const instruction = /^(\s*)(?:(%[\w.$-]+\s+=\s+))?([a-zA-Z_][\w.$-]*)(?=\s|$)(.*)$/;

function opcode(op: string): string {
  const kind = /(^|[_.])(call|invoke|helper|runtime_call|tailcall)/.test(op) ? 'call'
    : /^(br|branch|jump|ret|return|switch|throw|trap|unreachable)([_.]|$)/.test(op) ? 'control'
    : /(^|[_.])(load|store|alloc|mem|stack)/.test(op) ? 'memory'
    : /(^|[_.])const/.test(op) ? 'constant' : 'value';
  return `<b class="ir-op ir-${kind}">${esc(op)}</b>`;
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
  return (line: string): string => {
    const m = line.startsWith('    ') && instruction.exec(line);
    if (!m) return highlight(line, 'ir');
    const [, indent, result = '', op, rest] = m;
    return indent + `<span class="ir-result" style="width:${resultWidth}ch">${esc(result)}</span>` +
      `<span class="ir-mnemonic" style="width:${opWidth}ch">${opcode(op)}</span>` +
      `<span class="ir-args">${highlight(rest, 'ir')}</span>`;
  };
}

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
