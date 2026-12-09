const pm = require('picomatch');
const isMatch = pm('src/**/*.{js,ts}');
console.log(['src/a.js', 'src/x/y/b.ts', 'lib/c.js', 'src/d.css'].map(f => f + '=' + isMatch(f)).join(' '));
console.log(pm.makeRe('*.md').source);
