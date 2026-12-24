// glossary.js: every term the book defines in bold, with the spellings that count as a use, in book order (glossary/NN-*.js).
const fs = require('fs'), path = require('path'), dir = path.join(__dirname, 'glossary');
module.exports = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort().flatMap((f) => require(path.join(dir, f)));
