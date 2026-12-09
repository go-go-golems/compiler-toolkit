const pm = require('/home/manuel/code/wesen/2026-06-15--learn-grids/site/node_modules/picomatch');
const isMatch = pm('src/**/*.{js,ts}');
console.log(['src/a.js', 'src/x/y/b.ts', 'lib/c.js', 'src/d.css'].map(f => f + '=' + isMatch(f)).join(' '));
console.log(pm.makeRe('*.md').source);
