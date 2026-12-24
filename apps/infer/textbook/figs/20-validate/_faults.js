// the picture network with and without mistakes, for the figures of Chapter 20.
const G = require('book:lib/debug'), FA = require('book:lib/faulty'), S = require('book:lib/stages'), E7 = require('book:lib/engine7'), P = require('book:lib/pictures'), R = require('book:lib/rewrite'), { byRule } = require('book:lib/rule'), { NAMES } = require('book:lib/final');
const kernel = () => E7.build(S.clean(), { choose: FA.chooseBad }), right = () => E7.build(S.clean(), { choose: byRule }), rule = () => { const f = S.fresh(); R.trace(f, Infinity, FA.sets); return E7.build(f, { choose: byRule }); }, memory = () => FA.early(right(), 4, 5);
module.exports = { G, FA, S, E7, P, NAMES, kernel, right, rule, memory };
