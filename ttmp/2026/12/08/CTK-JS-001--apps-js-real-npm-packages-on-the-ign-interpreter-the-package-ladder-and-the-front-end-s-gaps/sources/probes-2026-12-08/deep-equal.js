const equal = require('/home/manuel/code/wesen/2026-06-15--learn-grids/site/node_modules/fast-deep-equal');
console.log(equal({ a: [1, 2, { b: 'x' }] }, { a: [1, 2, { b: 'x' }] }), equal([1, 2], [1, 3]), equal({ a: 1 }, { a: 1, b: undefined }), equal(new Date(0), new Date(0)), equal(/a/g, /a/g));
