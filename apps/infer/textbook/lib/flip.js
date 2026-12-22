// lib/flip.js: the digit network as a program, with one question. For Chapter 18.
const { weights: { W1, b1, W2, b2 } } = require('book:lib/digits');
//#region flip
// the network has learned light digits on a dark ground. A picture
// that is light on the whole is turned around first
function digits(lib, x) {
  if (lib.more(lib.mean(x, { axes: [1] }), 0.5)) x = lib.sub(1, x);
  const h = lib.relu(lib.add(lib.matmul(x, W1), b1));
  return lib.add(lib.matmul(h, W2), b2);
}
//#endregion
module.exports = { digits };
