// items.ts — where a suite's runner says what its items are (design §6.2, phase 3).
//
// Until a runner writes per-item records (`ctk-records/2`: it reads its items from GATED_ITEMS, one per line, and
// appends one JSON line per finished item to GATED_RESULTS), its suite is one item in the catalogue, the suite's
// name. A lister registered here, under a suite pattern (a name, a prefix up to a slash, or a `*` glob), gives the
// suite's own items instead: spec scripts, corpus programs, (project, test) pairs, (kernel, build) pairs, test files.
// A lister returns null when it cannot list (its data is not on this machine): the suite stays one item.

import type { ItemLister } from './catalogue.ts';

export const LISTERS: Record<string, ItemLister> = {};
