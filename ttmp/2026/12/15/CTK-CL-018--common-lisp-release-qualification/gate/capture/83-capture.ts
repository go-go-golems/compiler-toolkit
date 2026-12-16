// Explicitly linked only by a producer. The normal Gate check always requires
// every external fixture, even if one goes missing from the source tree.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { register } from '../83-compatibility.ts';
export default (g: GateConfig) => register(g,true);
