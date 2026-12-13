// Workbench data only. Native binaries and executable bytecode never enter a capture.
import type { CompileSummary, OutputResult } from '@go-go-golems/ctk-workbench';
import type { NativeTarget } from './targets.ts';

export const format = 'ctk-js-workbench/2';
export type Listing = Omit<OutputResult, 'program' | 'binary' | 'profile'>;
export interface Capture {
  format: typeof format;
  file: string;
  source: string;
  mode: 'body' | 'script';
  optimize: boolean;
  train: boolean;
  maxCallee: number;
  eliminateLoads: boolean;
  target: NativeTarget;
  summary: CompileSummary;
  bytecode: Listing;
  assembly: Listing;
}

export function captureListing({ target, text, index, trace, ms, notes, symbols, code }: OutputResult): Listing {
  return { target, text, index, trace, ms, ...(notes ? { notes } : {}), ...(symbols ? { symbols } : {}), ...(code ? { code } : {}) };
}
