import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const fixture = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const source = fixture('r7rs-tests.scm');
assert.equal(createHash('sha256').update(source).digest('hex'), '1d712e27d81f7a04c2efefb004d786db512c4855bc6028100990501564810be5');

// This index is for the pinned file only. A change of revision requires a new
// reference run and review of setup ranges, continuations and grouped checks.
const forms = new Map<number, string>();
const groups = new Map<number, string>();
let start = 0, section = '';
for (const [index, text] of source.split('\n').entries()) {
  const line = index + 1;
  const title = text.match(/^\(test-begin "(\d[^"]*)"/);
  if (title) section = title[1];
  if (line >= 603 && line <= 621) continue; // commented-out ellipsis examples
  if (text.startsWith('(') && line !== 729 && line !== 1213) {
    start = line;
    groups.set(start, section);
    forms.set(start, '');
  }
  if (start) forms.set(start, forms.get(start)! + text + '\n');
}

// [first dependent form, last dependent form, ...prerequisite forms].
// Bring in only the bindings the example uses. Exception handlers also need
// the preceding calls which mutate something-went-wrong.
const setup = [
  [73,73,71], [77,77,74], [199,199,182], [293,305,283,288,290], [305,305,295],
  [339,342,331,338], [358,370,357], [372,382,371], [384,393,383],
  [440,440,432,439], [450,450,442,449], [460,460,452,459], [464,476,463],
  [478,484,477], [486,496,485], [500,500,497], [509,516,508], [518,526,517],
  [536,536,527,535], [636,636,634], [638,638,637], [688,695,682],
  [714,720,713], [722,727,721], [853,853,849], [1676,1676,1672], [1779,1781,1767],
  [1847,1850,1837,1838], [1848,1850,1847], [1850,1850,1849],
  [1861,1864,1837,1853], [1862,1864,1861], [1864,1864,1863],
  [1895,1895,1887], [1917,1927,1900], [2189,2192,2185],
  [2239,2244,2233], [2284,2304,2278], [2318,2460,2317], [2468,2495,2467],
];
function form(line: number) {
  const text = forms.get(line);
  assert.ok(text, 'expected top-level form at L' + line);
  return text.trimEnd();
}

export interface Case { id: string; section: string; program: string; expected: string }

export function cases(): Case[] {
  const reference = fixture('reference.txt');
  assert.equal(createHash('sha256').update(reference).digest('hex'), 'f6e5dbdb37269f0cd774df859f6d69ca41362beb1ba8b2e217caaa50f650b78c');
  const events = new Map<number, string[]>();
  for (const row of reference.trimEnd().split('\n')) {
    const [, location, expected] = /^REF (\d+) (.*)$/.exec(row)!;
    const line = Number(location);
    if (!events.has(line)) events.set(line, []);
    events.get(line)!.push(JSON.parse(expected));
  }
  const result: Case[] = [];
  for (const [line, values] of events) {
    const prefix = setup.flatMap(([from, to, ...defs]) => line >= from && line <= to ? defs.map(form) : []);
    // CTK reads a vector prefix and its parenthesized contents as two
    // operands. Drop the prefix on the discarded expectation only, so the
    // compiler reaches the actual expression. Chibi supplies the oracle.
    const input = form(line).replace(/^\(test #(?:u8)?\(/, '(test (');
    // Within a sequence of tests, stop at the selected expression. Continuing
    // past it can mutate the reported object (L1099 eventually makes a cycle).
    const checks = [...input.matchAll(/^ +\(test .*$/gm)];
    if (values.length > 1 && !input.startsWith('(test-')) assert.equal(checks.length, values.length, 'L' + line);
    for (const [index, expected] of values.entries()) {
      const check = checks[index];
      let body = input;
      if (check && index < values.length - 1) {
        body = input.slice(0, check.index + check[0].length) + (line === 2034 ? '))' : ')');
      }
      const id = line + '.' + (index + 1);
      result.push({ id, section: groups.get(line)!, expected, program: [...prefix, body].join('\n') });
    }
  }
  assert.equal(result.length, 1240);
  assert.equal(new Set(result.map(c => c.section)).size, 18);
  return result;
}
