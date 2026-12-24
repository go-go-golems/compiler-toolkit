// refs.js: every source the book links with lab:demo?id=…, from refs/NN-*.js.
const fs = require('fs'), path = require('path'), dir = path.join(__dirname, 'refs');
module.exports = Object.assign({}, ...fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort().map((f) => require(path.join(dir, f))));
