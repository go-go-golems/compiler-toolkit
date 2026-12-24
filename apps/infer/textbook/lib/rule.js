// lib/rule.js: the kernels that Chapters 8 and 9 end with, chosen by a rule and not by the tuner.
const C = require('book:lib/conv'), E7 = require('book:lib/engine7'), { template } = require('book:lib/matmul');
// what Chapters 8 and 9 end with: packed products, and Winograd's method wherever it applies
const byRule = (k) => (k.heavy?.is('conv') ? C.winograd(4)(k) ?? C.channelsLast()(k) : null) ?? (k.heavy?.is('matmul') && k.shapes.y.length > 2 ? template({ R: 2, C: 16, packed: true })(k) : null) ?? E7.byHand(k), packed = (k) => (k.heavy?.is('conv') ? E7.byHand(k) : byRule(k));
module.exports = { byRule, packed };
