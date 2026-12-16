import type { GateConfig } from '@go-go-golems/ctk-gate';
import { compare } from './73-compare.ts';

export default (g: GateConfig) => compare(g, ['host']);
