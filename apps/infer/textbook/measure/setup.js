// measure/setup.js: lets the scripts here require the book's modules as the reader does, book:lib/x.
process.env.BOOK_ROOT = require('path').resolve(__dirname, '..');
module.exports = require('../../../../os/textbook/harness/book-require.js');
