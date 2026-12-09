const ms = require('/home/manuel/code/wesen/2026-06-15--learn-grids/site/node_modules/ms');
console.log(ms('2 days'), ms('1h'), ms('-3.5m'), ms(60000), ms(2 * 60000, { long: true }), ms(36e5 * 30, { long: true }));
