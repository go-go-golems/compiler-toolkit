import type { GateConfig } from '@go-go-golems/ctk-gate';
import { profiles } from './86-pools.ts';

// Link this instead of 86-pools.ts for the representation comparison.
export default (g: GateConfig) => profiles(g, true);
