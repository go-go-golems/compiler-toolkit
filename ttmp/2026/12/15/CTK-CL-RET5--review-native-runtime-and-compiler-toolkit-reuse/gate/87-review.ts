// Cumulative functional evidence. Request timing with a single owning config.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import native from '../../CTK-CL-016--general-common-lisp-native-compilation/gate/86-native-evidence.ts';
import boundaries from './65-boundaries.ts';
import roots from './66-scheme.ts';
import shared from './67-scheme-snapshot.ts';
import copy from './68-snapshot.ts';
import homes from './70-homes.ts';
import allocate from './71-home-tests.ts';
import references from './74-tail-references.ts';
import programs from './75-tail-programs.ts';
import exchange from './76-exchange.ts';
import visitor from './77-visitor.ts';

export default (g: GateConfig) => {
  for (const configure of [native, boundaries, roots, shared, copy, homes, allocate, references, programs, exchange, visitor])
    configure(g);
};
