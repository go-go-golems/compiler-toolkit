// semver-many: K generated versions checked against generated ranges, sorted, and the highest satisfying, N times;
// the checksum is the counts and the first and last of the sorted list.
const semver = require('semver');
let seed = SEED;
const rnd = k => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % k);
const versions = [], ranges = [];
for (let i = 0; i < K; i++) versions.push(rnd(5) + '.' + rnd(20) + '.' + rnd(30) + (rnd(6) === 0 ? '-beta.' + rnd(4) : ''));
const OPS = ['^', '~', '>=', '<', ''];
for (let i = 0; i < 40; i++) ranges.push(OPS[rnd(5)] + rnd(5) + '.' + rnd(20) + '.' + rnd(30) + (rnd(3) === 0 ? ' || ' + rnd(5) + '.x' : ''));
let sat = 0, sorted = null, max = '';
for (let n = 0; n < N; n++) {
  sat = 0;
  for (const r of ranges) for (const v of versions) if (semver.satisfies(v, r)) sat++;
  sorted = semver.sort(versions.slice());
  max = ranges.map(r => semver.maxSatisfying(versions, r) || '-').join(',');
}
console.log(sat, sorted[0], sorted[sorted.length - 1], max.length);
