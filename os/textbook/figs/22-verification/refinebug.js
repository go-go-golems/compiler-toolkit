// Figure 22.2 — the step after the bug of §22.4, where the refinement check first notices: Figure 22.1's square for
// the buggy kernel with one process, from the checker's counterexample (lib/verify22.js, refinement without the invariant).
require('../_svg.js');
const R = require('./refinement.js');
module.exports = () => R.draw('bad', 180, 'buggy kernel, one process: the step after the duplicate');
if (require.main === module) process.stdout.write(module.exports());
