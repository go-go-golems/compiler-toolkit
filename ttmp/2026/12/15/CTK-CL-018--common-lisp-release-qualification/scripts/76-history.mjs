// Hold registration fixed and observe the same target after exactly one
// original predecessor, then repeat both controls in reverse order.
import { measure, publish } from './71-measure.mjs';

const [cache, history] = process.argv.slice(2);
const records = [];
for (const [prior, target] of [['FORMAT.E.1', 'FORMAT.E.2'], ['READ-SYMBOL.24', 'APROPOS-LIST.ERROR.2']]) {
  for (const include of [false, true, true, false]) {
    const names = include ? [prior, target] : [target];
    const record = measure(cache, history, 'fresh', names);
    console.log('HISTORY', names, record.rows.map(row => row[4]));
    records.push(record);
  }
}
publish(records);
