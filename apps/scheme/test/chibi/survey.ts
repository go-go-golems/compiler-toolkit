import { compile, decode } from '../../src/index.ts';
import { parseNumber } from '../../src/numeric-syntax.ts';
import { REAL, TRUE, realText, wrappers, show } from '../../src/values.ts';
import type { Case } from './cases.ts';

export const harness = `
(import (scheme base) (ctk observe))
(define-syntax test (syntax-rules () ((_ expected expr) (observe! expr))))
(define-syntax test-error (syntax-rules () ((_ expr) (guard (err (else (observe-condition! err))) (observe! expr)))))
(define-syntax test-values (syntax-rules () ((_ expected expr) (observe! (call-with-values (lambda () expr) list)))))
(define-syntax test-assert (syntax-rules () ((_ name expr) (observe! (if expr #t #f)))))
`;
export type Status = 'pass' | 'fail' | 'unsupported' | 'untested';
export interface Outcome { status: Status; detail: string }

// Chibi lib/chibi/test.scm, test-equal? and approx-equal?. Only an
// inexact expectation permits approximation. Zero uses absolute error.
function matches(value: number | boolean | string, inexact: boolean, expected: string) {
  // Chibi's writer mixes decimal and hexadecimal bytes in one datum.
  if (expected.startsWith('#u8('))
    return show(value) === expected.replace(/#x([0-9a-f]+)/gi, (_, digits) => String(parseInt(digits, 16)));
  if (typeof value !== 'number') return show(value) === expected;
  if (/^-?\d+$/.test(expected)) return !inexact && String(value) === expected;
  if (expected === '+inf.0' || expected === '-inf.0')
    return value === (expected[0] === '-' ? -Infinity : Infinity);
  if (expected === '+nan.0' || expected === '-nan.0') return Number.isNaN(value);
  const target = Number(expected);
  if (!Number.isFinite(target) || !Number.isFinite(value)) return false;
  const scale = value === 0 || target === 0 ? 1 : Math.max(Math.abs(value), Math.abs(target));
  return Math.abs(value - target) / scale < 1e-5;
}

interface Observation { raw: bigint; raised: boolean; value: ReturnType<typeof decode> }

export function judge(expected: string, { raw, value, raised }: Observation): Outcome {
  if (expected === '<error>' || raised)
    return expected === '<error>' && raised ? { status: 'pass', detail: '' } :
      { status: 'fail', detail: raised ? 'unexpected condition' : 'expected a Scheme condition' };
  const inexact = (raw & 7n) === REAL;
  if ((raw & ~0xfffffff8n) === (wrappers.get('rect')! | TRUE)) {
    const want = parseNumber(expected), got = parseNumber(String(value));
    if (typeof want === 'object' && 'real' in want && typeof got === 'object' && 'real' in got) {
      const same = (k: 'real' | 'imag') => {
        const a = got[k], b = want[k];
        if (typeof b === 'number') return typeof a === 'number' && matches(a, true, realText(b));
        return typeof a === 'bigint' ? a === b : typeof a === 'object' && typeof b === 'object' &&
          a.numerator === b.numerator && a.denominator === b.denominator;
      };
      if (same('real') && same('imag')) return { status: 'pass', detail: '' };
    }
  }
  if (matches(value, inexact, expected)) {
    return { status: 'pass', detail: '' };
  }
  const actual = (inexact ? 'inexact ' : '') + show(value);
  return { status: 'fail', detail: 'expected ' + expected + ', got ' + actual };
}

export function survey({ program, expected, id, prior = 0 }: Case): Outcome {
  let compiled;
  try {
    compiled = compile(harness + program, 'chibi');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const diagnostic = /^chibi:\d+:\d+: (.*)$/.exec(message)?.[1];
    if (!diagnostic) throw error;
    return { status: 'unsupported', detail: diagnostic };
  }
  try {
    const events: Observation[] = [];
    const instance = compiled.instantiate((raw, memory, raised) => {
      events.push({ raw, raised, value: decode(raw, memory, true) });
    }, { environment: new Map([['PATH', '/usr/bin:/bin']]) });
    instance.invoke('main', []);
    const index = prior + Number(id.split('.')[1] ?? 1) - 1;
    if (!events[index]) return { status: 'fail', detail: 'missing observation ' + (index + 1) };
    return judge(expected, events[index]);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    if (expected === '<error>' && /unreachable/.test(detail))
      return { status: 'untested', detail: 'untyped trap, cannot verify Scheme exception' };
    return { status: 'fail', detail };
  }
}
