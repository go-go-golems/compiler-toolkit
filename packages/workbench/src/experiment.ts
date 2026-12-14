// Worker-owned optimizer observations. Values, closures and executable checkpoints never cross to the page.
import type { Help, ParamControl } from '@go-go-golems/compiler-toolkit';

export interface PassOccurrence {
  id: string;
  name: string;
  status: 'executed' | 'reused' | 'disabled' | 'skipped';
  /** False for required steps. */
  editable?: boolean;
  changed?: boolean;
  ms?: number;
  help?: Help;
  /** Values bind to CompileSpec.options[name]. */
  controls?: readonly ParamControl[];
}

export interface Decision {
  occurrence: string;
  fn: string;
  outcome: string;
  reason: string;
  loc?: string;
  /** IDs in the recorded input or output snapshot. */
  values?: number[];
  facts?: Record<string, string | number | boolean>;
}

export interface RegisterInterval {
  name: string;
  start: number;
  end: number;
  location: string;
  crossesCall?: boolean;
  value?: number;
}

export interface RegisterProfile {
  fn: string;
  stats: Record<string, number>;
  intervals?: RegisterInterval[];
}

export interface AllocationProfile {
  registers?: RegisterProfile[];
  training?: { id: string | number; sites: { kind: string; count: number; fn?: string; loc?: string }[] };
  objects?: { candidates: number; virtual: number; real: Record<string, number> };
}

export interface Experiment {
  passes: PassOccurrence[];
  decisions?: Decision[];
  allocations?: AllocationProfile;
  /** Extra pipeline-wide fields, including the JS inlining budget. */
  controls?: readonly ParamControl[];
  copyMs?: number;
  suffixMs?: number;
  /** The worker can request the same training profile for an explicit edit. */
  trained?: boolean;
}
