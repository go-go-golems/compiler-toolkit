import { numeric, realValue } from './arithmetic.ts';
import { integer, integerValue } from './bounds.ts';
import { typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { list } from './list.ts';
import type { Machine } from './machine.ts';
import { asFraction } from './real.ts';
import type { World } from './world.ts';

const units = 1_000_000n; // host clocks are in microseconds
const day = 86400n;
const monthLengths = [31,28,31,30,31,30,31,31,30,31,30,31];
function daysInMonth(year: bigint, month: number) {
  if (month === 2 && year % 4n === 0n && (year % 100n !== 0n || year % 400n === 0n)) return 29;
  return monthLengths[month - 1];
}

/** Gregorian day 0 is Monday, January 1, 1 CE. */
function before(year: bigint) {
  const y = year - 1n;
  return 365n * y + y / 4n - y / 100n + y / 400n;
}

const epoch = before(1900n);
const unix = (before(1970n) - epoch) * day;
const cycle = before(401n); // 400 years, including 97 leap days
export function universal(microseconds: bigint) {
  // Truncation is floor in the universal time domain, including before 1970.
  return (microseconds + unix * units) / units;
}

function split(seconds: bigint) {
  // An explicit zone can put the local date in December 1899.
  const absolute = seconds + epoch * day;
  const days = absolute / day;
  // The estimate can be high by at most one year (97 < 365).
  let year = (days / cycle) * 400n + (days % cycle) / 365n + 1n;
  if (before(year) > days) year--;
  let date = Number(days - before(year)) + 1, month = 1;
  while (date > daysInMonth(year, month)) {
    date -= daysInMonth(year, month);
    month++;
  }
  return { year, month, date, weekday: days % 7n,
    hour: absolute / 3600n % 24n, minute: absolute / 60n % 60n, second: absolute % 60n };
}

export type Clock = 'unix' | 'elapsed' | 'cpu';

export function installCalendar(w: World, m: Machine, clock: (kind: Clock) => bigint, sleep: (us: bigint) => void) {
  const h = w.heap;
  const now = () => universal(clock('unix'));
  w.symbol(w.cl('INTERNAL-TIME-UNITS-PER-SECOND')).value.defineConstant(h.integer(units));
  m.define('GET-UNIVERSAL-TIME', 0, () => [h.integer(now())]);
  m.define('GET-INTERNAL-REAL-TIME', 0, () => [h.integer(clock('elapsed'))]);
  m.define('GET-INTERNAL-RUN-TIME', 0, () => [h.integer(clock('cpu'))]);
  m.define('SLEEP', 1, ([x]) => {
    const kind = h.kind(x);
    if (!numeric(kind) || kind === 'complex') typeFault(w, x, 'REAL', 'expected a real duration');
    const [n, d] = asFraction(realValue(h, x));
    if (n < 0n) typeFault(w, x, list(h, [w.cl('REAL'), 0n]), 'expected a nonnegative duration');
    sleep((n * units + d - 1n) / d); // ceil so a positive duration stays positive
    return [w.nil];
  });

  // Time zones are rational hours west of Greenwich, in whole seconds.
  function west(zone: Word) {
    const k = h.kind(zone);
    if (!integer(k) && k !== 'ratio') typeFault(w, zone, 'RATIONAL', 'expected a rational time zone');
    const [n, d] = asFraction(realValue(h, zone));
    if (n < -24n * d || n > 24n * d)
      typeFault(w, zone, list(h, [w.cl('RATIONAL'), h.integer(-24n), h.integer(24n)]), 'expected a time zone within 24 hours');
    if ((n * 3600n) % d !== 0n)
      typeFault(w, h.ratio(n * 3600n, d), 'INTEGER', 'expected a time zone in integral seconds');
    return n * 3600n / d;
  }

  function decode(time: bigint, zone = h.integer(0n)) {
    const t = split(time - west(zone));
    return [t.second, t.minute, t.hour, BigInt(t.date), BigInt(t.month), t.year, t.weekday]
      .map(n => h.integer(n)).concat(w.nil, zone);
  }
  m.define('GET-DECODED-TIME', 0, () => decode(now()));
  m.define('DECODE-UNIVERSAL-TIME', [1, 2], ([x, zone]) => {
    const t = integerValue(w, x);
    if (t < 0n) typeFault(w, x, 'UNSIGNED-BYTE', 'expected a universal time');
    return decode(t, zone);
  });

  function part(word: Word, min: number, max: number) {
    const n = integerValue(w, word);
    if (n < min || n > max)
      typeFault(w, word, list(h, [w.cl('INTEGER'), h.integer(BigInt(min)), h.integer(BigInt(max))]),
        'time component outside ' + min + ' to ' + max);
    return Number(n);
  }

  m.define('ENCODE-UNIVERSAL-TIME', [6, 7], ([ss, mm, hh, dd, mo, yy, zone = h.integer(0n)]) => {
    let year = integerValue(w, yy);
    if (year < 0n) typeFault(w, yy, 'UNSIGNED-BYTE', 'expected a nonnegative year');
    if (year < 100n) {
      const first = split(now()).year - 50n;
      year = first + (100n + year - first % 100n) % 100n;
    }
    const month = part(mo, 1, 12);
    let index = part(dd, 1, daysInMonth(year, month)) - 1;
    for (let i = 1; i < month; i++) index += daysInMonth(year, i);
    const seconds = part(hh, 0, 23) * 3600 + part(mm, 0, 59) * 60 + part(ss, 0, 59);
    const time = (before(year) - epoch + BigInt(index)) * day + BigInt(seconds) + west(zone);
    if (time < 0n) typeFault(w, h.integer(time), 'UNSIGNED-BYTE', 'time is before the universal epoch');
    return [h.integer(time)];
  });
}
