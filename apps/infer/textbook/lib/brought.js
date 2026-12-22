// lib/brought.js: the network of Chapter 18 as a graph, and the compiler at every stage of the chapter.
const M = require('book:lib/mine'), { readModel } = require('book:lib/onnx4'), E4 = require('book:lib/engine4'), R = require('book:lib/rewrite'), P = require('book:lib/partition'), L = require('book:lib/plugin'), { LIBRARY } = require('book:lib/library'), { decompose } = require('book:lib/decompose'), { median } = require('book:lib/median');
//#region importMore
// four more operators for the importer of Chapter 4
Object.assign(E4.IMPORT, {
  MedianFilter: (b, a) => b.median(...a),
  KeepLargest: (b, a, { k }) => b.largest(...a, { k }),
  HardSwish: (b, a) => b.hardswish(...a),
  MaxPool: (b, a, { kernel_shape: [p, q], strides: [s, t] }) =>
    (p === 2 && q === 2 && s === 2 && t === 2 ? b.maxpool(...a) : null),
});
//#endregion
const network = ({ apart = true, rewrite = true } = {}) => { const fn = E4.importGraph(readModel(M.onnx()).graph); if (apart) fn.apply(decompose); if (rewrite) fn.apply(R.optimize); return fn; };
// the stages: a name, and a function that makes the runner. `plugins` are registered before and removed after
const STAGES = [
  { key: 'library', name: 'the library alone', apart: false, options: { compiled: () => false } },
  { key: 'divided', name: 'divided', apart: false },
  { key: 'apart', name: 'hardswish taken apart', apart: true },
  { key: 'maxpool', name: 'a plugin for maxpool', apart: true, plugins: [L.MAXPOOL] },
  { key: 'largest', name: 'a formula for largest', apart: true, plugins: [L.MAXPOOL, L.LARGEST] },
  { key: 'median', name: 'median by hand', apart: true, plugins: [L.MAXPOOL, L.LARGEST], options: { library: { ...LIBRARY, median } } },
];
const make = ({ apart, plugins = [], options = {} }) => { for (const p of plugins) L.plugin(p); try { return P.build(network({ apart }), { choose: L.choose, ...options }); } finally { for (const p of plugins) L.remove(p.kind); } };
module.exports = { network, STAGES, make };
