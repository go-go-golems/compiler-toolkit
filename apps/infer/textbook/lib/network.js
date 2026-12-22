// lib/network.js: the second network after rewriting and fusion, and its kernels by name; for pictures and playgrounds.
const P = require('book:lib/pictures'), { readModel } = require('book:lib/onnx4'), E = require('book:lib/engine4'), R = require('book:lib/rewrite'), F = require('book:lib/fuse');
const network = () => { const fn = E.importGraph(readModel(P.onnx()).graph); fn.apply(R.optimize); return fn; };
let KERNELS = null; const networkKernels = () => { if (!KERNELS) { KERNELS = {}; let c = 0, m = 0; for (const k of F.fuse(F.kernelsOf(network())).map(F.canonical)) KERNELS[k.heavy?.is('conv') ? `convolution ${++c}` : k.heavy ? `matrix product ${++m}` : k.d.sum ? 'average' : 'preparation'] = k; } return KERNELS; };
const input = (i = 3) => { const p = P.picture(i, 0, 0); return p.data ?? p; };
module.exports = { network, networkKernels, input };
