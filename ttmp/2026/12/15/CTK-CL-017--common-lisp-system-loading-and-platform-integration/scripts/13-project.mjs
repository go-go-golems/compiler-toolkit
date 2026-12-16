// Read the JSONL produced by the quiet-host measurement. No tests or timers.
import { readFileSync } from 'node:fs';

const rows = readFileSync(process.argv[2], 'utf8').trim().split('\n').map(s => JSON.parse(s));
const header = rows.shift(), total = rows.pop();
if (header.mode !== 'measure' || total.tested !== rows.length || total.represented !== 3672)
  throw Error('expected the complete Flexi timing sample');
const sum = (cases, key) => cases.reduce((a, r) => a + key(r), 0);
const sec = ms => (ms / 1000).toFixed(2);
const mins = ms => (ms / 60000).toFixed(2);
const families = new Set(rows.map(r => r.family));
console.log('CTK Flexi Streams projection, ' + header.commit + ', ' + header.node + ' ' + header.arch);
console.log('One fresh system load took ' + sec(header.setupMs) + ' seconds. Each scheduled family adds one load.\n');
console.log('| Text family | Copies checked | Matrix | Line sample (s) | Sequence sample (s) | Projected matrix (min) |');
console.log('| --- | ---: | ---: | ---: | ---: | ---: |');
for (const family of families) {
  const group = rows.filter(r => r.family === family);
  const sample = name => sec(sum(group.filter(r => r.copy === name), r => r.ms));
  console.log(`| ${family} | ${group.length} | ${sum(group, r => r.represented)} | ${sample('copy-stream')} | ${sample('copy-stream*')} | ${mins(sum(group, r => r.ms * r.represented))} |`);
}
console.log('\nUnicode by input encoding and byte order, setup included');
const unicode = rows.filter(r => r.family === 'unicode_demo');
// Three EOL variants per input encoding, two copy strategies per variant.
for (let i = 0; i < unicode.length; i += 6) {
  const group = unicode.slice(i, i + 6);
  console.log(group[0].from, sum(group, r => r.represented), mins(header.setupMs + sum(group, r => r.ms * r.represented)), 'minutes');
}
console.log('\nMeasured ' + total.tested + ' copies in ' + sec(total.sampleMs) + ' seconds.');
for (const method of ['copy-stream', 'copy-stream*'])
  console.log(method, sec(sum(rows.filter(r => r.copy === method), r => r.ms)), 'seconds.');
console.log('Projected ' + total.represented + ' copies in ' + mins(total.estimateMs) + ' core-minutes, or ' +
  mins(total.estimateMs + families.size * header.setupMs) + ' including one fresh system load per family.');
console.log('Scheduling Unicode in its five input groups adds four more fresh loads, bringing the projection to ' +
  mins(total.estimateMs + (families.size + 4) * header.setupMs) + ' core-minutes.');
console.log('Each source and copy method contributes its observed time multiplied by the number of target variants and four I/O direction pairs.');
console.log('The estimate ignores direction and target effects, variation in VM warmup, contention, queueing and the overhead of the upstream test runner.');
