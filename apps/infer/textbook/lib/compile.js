// lib/compile.js: from an ONNX file to an engine file, everything that this book has built. For minirt build.
const { readModel } = require('book:lib/onnx4'), E4 = require('book:lib/engine4'), R = require('book:lib/rewrite'), F = require('book:lib/fuse'), C = require('book:lib/choose'), T = require('book:lib/tuner'), P = require('book:lib/program'), M = require('book:lib/memory'), W = require('book:lib/file');
const rewritten = (onnx) => { const fn = E4.importGraph(readModel(onnx).graph); fn.apply(R.optimize); return fn; };
//#region compile
function compile(onnx, { tune = T.tune, ...options } = {}) {
  const fn = rewritten(onnx);                       // Chapters 2 to 4
  const kernels = F.fuse(F.kernelsOf(fn));                // Chapter 7
  const problem = C.problemOf(kernels, { tune });  // Chapters 6 to 10
  const { chosen } = C.solve(problem);                   // Chapter 11
  const program = P.programOf(problem, chosen, { param: fn.params[0],
    result: kernels.result, types: kernels.types });
  const plan = M.planOf(program);                        // Chapter 14
  return W.write(program, plan, options);
}
//#endregion
module.exports = { compile, rewritten };
