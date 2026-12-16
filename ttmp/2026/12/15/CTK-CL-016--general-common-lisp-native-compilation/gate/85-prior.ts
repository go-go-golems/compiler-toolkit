// Keep each historical suite and expected count on its original ticket.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import prior from '../../CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/85-prior.ts';
import grid from '../../../14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/gate/82-grid.ts';
import graphs from '../../CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/51-graphs.ts';
import slots from '../../CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/52-slots.ts';
import selections from '../../CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/53-selections.ts';
import holdout from '../../CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/54-dispatch-holdout.ts';
import reentrant from '../../CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/55-reentrant-slots.ts';

export default (g: GateConfig) => {
  for (const configure of [prior, grid, graphs, slots, selections, holdout, reentrant]) configure(g);
};
