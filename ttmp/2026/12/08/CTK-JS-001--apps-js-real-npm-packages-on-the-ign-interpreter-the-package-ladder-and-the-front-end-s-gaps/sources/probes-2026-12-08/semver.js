const semver = require('/home/manuel/code/wesen/2026-06-15--learn-grids/site/node_modules/semver');
console.log(semver.valid('1.2.3'), semver.valid('a.b.c'), semver.satisfies('1.2.3', '^1.0.0'), semver.gt('2.0.0', '1.9.9'));
console.log(semver.inc('1.2.3', 'minor'), semver.sort(['1.10.0', '1.2.0', '1.9.1']).join(' '), semver.maxSatisfying(['1.2.3', '1.4.0', '2.0.0'], '~1.4'));
