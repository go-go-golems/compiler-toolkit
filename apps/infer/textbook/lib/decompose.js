// lib/decompose.js: operators that are only another way to write several known ones. For Chapter 18.
const { tk, Net, shapeOf } = require('book:lib/ir4'), { scalar } = require('book:lib/rewrite'); require('book:lib/library');
//#region decompose
const decompose = tk.rules('decompose', Net)
  // x · clip(x + 3, 0, 6) / 6, and clip(z, 0, 6) = 6 − relu(6 − relu(z))
  .rule('hardswish').match('hardswish(x)')
    .to(({ x }, b) => {
      const num = (v) => b.weight({ value: scalar(v) });
      const low = b.relu(b.add(x, num(3)));
      const clipped = b.sub(num(6), b.relu(b.sub(num(6), low)));
      return b.mul(x, b.mul(clipped, num(1 / 6)));
    });
//#endregion
const pass = tk.pass('decompose').rules(decompose);
module.exports = { decompose: pass, rules: decompose };
