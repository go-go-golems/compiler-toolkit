// Describe the stored evidence. This does not execute the suite.
import {readFileSync} from 'node:fs';
const lines = readFileSync('apps/scheme/test/chibi/coverage.tsv','utf8').trimEnd().split('\n').slice(1);
const rows = lines.map(line => line.split('\t'));
console.log({events:rows.length, ids:new Set(rows.map(r=>r[0])).size,
  forms:new Set(rows.map(r=>r[0].split('.')[0])).size,
  passes:rows.filter(r=>r[2]==='pass').length});
console.log('one evolving object', rows.filter(r=>r[0].startsWith('1099.')).map(r=>r[0]));
