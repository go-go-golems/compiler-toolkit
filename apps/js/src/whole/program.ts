import type { Loc, ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR, WasmModule } from '@go-go-golems/ctk-mid';
import type { Image } from '../image.ts';
import type { RuntimeModule } from '../rtq/lib.ts';
import type { GcOptions } from '../rtq/gc.ts';
import type { ProfileMatch } from '../feedback.ts';
import type { Profile } from '../profile.ts';
import type { PruneResult } from '../prune.ts';
import type { TjsIR } from '../tjs.ts';

// ---------------------------------------------------------------- the module
export interface WholeProgram {
  /** Static transformations selected before Mid optimization. */
  ssrSelections?: SsrSelections;
  ir: ModuleOf<MidIR>;
  shell: WasmModule;
  names: string[];
  module: RuntimeModule;
  image: Image;
  tjs: ModuleOf<TjsIR>;
  /** the program's functions: compiled, refused (and why), and named by closures without IR */
  compiled: string[];
  rejected: Map<string, string>;
  rejectedAt: Map<string, Loc | null>;
  withoutIR: string[];
  /** the profile compiled with, matched with the program's functions (null: none) */
  profile: ProfileMatch | null;
  /** the guards of speculated code, by their number in countBailouts's output */
  guards: GuardSite[];
  /** the OSR versions made, per function (CTK-JS-022; null without a profile, or with them off) */
  osr: Map<string, string[]> | null;
  /** the built-in functions kept and left out (prune.ts) */
  pruned: PruneResult;
}

/** which guards of speculated code fail whatever their values (CTK-JS-014's tests of the bailout paths): every one, or
 * about one in three, chosen by a seed (the guard's number in the module and the seed, hashed) */
export type ForcedBailouts = 'all' | { seed: number };

export type SsrSelections = Partial<Record<SsrExperiment | 'construction', number>>;
export type SsrExperiment = 'iteration' | 'props' | 'strings' | 'dispatch' | 'output' | 'scan';

export interface WholeOptions {
  /** Install readStdin() for hosts providing WASI fd_read. */
  stdin?: boolean;
  /** Opt-in project-local experiments. Omission keeps the ordinary compiler. */
  ssrExperiments?: readonly SsrExperiment[];
  /** the collector's options (rtq/gc.ts: the stress mode's interval, the heap verifier) */
  gc?: GcOptions;
  /** a training run's profile (speculateWhole) */
  profile?: Profile;
  /** guards made to fail (a test of the generic regions: the output stays node's) */
  bailouts?: ForcedBailouts;
  /** count each guard's failures and print them to standard error at exit (S7: `ctk-js-bailout <i> <count>` lines,
   * read back by bailoutCounts) */
  countBailouts?: boolean;
  /** keep every built-in function, reachable or not (prune.ts; default false) */
  keepBuiltins?: boolean;
  /** property access through inline caches (CTK-JS-007; default true): false gives the generic builtins alone */
  ics?: boolean;
  /** the engine tiers a function up only when it is entered (V8's Wasm, which has no on-stack replacement): no hot call
   * is inlined into a function training entered fewer than HOT times (CTK-JS-017 D4; default false, the native build) */
  tierUpOnEntry?: boolean;
  /** The inliner’s per-callee budget, in bytecode bytes. */
  maxCallee?: number;
  /** load elimination over the speculative regions (CTK-JS-018 R2, maps.ts; default true): false for differential runs */
  eliminateLoads?: boolean;
  /** OSR versions of long-running loops, which a bailout goes on in at the next loop header (CTK-JS-022; default true):
   * false for the A/B (tools/bench-js's ours-pgo-no-osr) */
  osr?: boolean;
}

/** a guard of a compiled program (WholeProgram.guards): its site and its op; `version` 2 for an OSR version's guard
 * (CTK-JS-022 §4.5) */
export interface GuardSite {
  site: string;
  guard: string;
  version?: number;
}
