// picomatch-many: 24 globs compiled and matched against K generated paths, N times; the checksum is the matches per glob.
const pm = require('picomatch');
let seed = SEED;
const rnd = k => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % k);
const DIRS = ['src', 'lib', 'test', 'docs', 'node_modules', '.git', 'a', 'b'], EXT = ['js', 'ts', 'md', 'json', 'css', 'mjs'];
const paths = [];
for (let i = 0; i < K; i++) {
  const d = Array.from({ length: 1 + rnd(4) }, () => DIRS[rnd(8)]).join('/');
  paths.push(d + '/f' + rnd(100) + '.' + EXT[rnd(6)]);
}
const GLOBS = ['**/*.js', 'src/**/*.{js,ts}', '!**/node_modules/**', '*.md', 'test/**', '**/f1?.*', 'lib/*/f[0-4]*.ts', '**/.git/**', 'a/**/b/*.json', '**/*.@(css|mjs)', 'docs/**/*.md', '**/f+([0-9]).js', 'src/*', '**', '{a,b}/**/*.ts', '**/!(f1).js', 'lib/**/f?.json', '*/*/*.css', '**/f9*', 'test/**/*.{js,mjs}', 'b/a/**', '**/*.ts', 'src/**/f[5-9]0.*', '**/lib/**'];
let counts = null;
for (let n = 0; n < N; n++) {
  const ms = GLOBS.map(g => pm(g, { dot: true }));
  counts = ms.map(m => paths.reduce((c, p) => c + (m(p) ? 1 : 0), 0));
}
console.log(counts.join(' '));
