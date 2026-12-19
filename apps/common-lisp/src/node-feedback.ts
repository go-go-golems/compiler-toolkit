/** An optional Node owner for the bytes used by both training and deployment.
 * The feedback record contains counts, never Lisp objects or compiler inputs. */
import { Collection, Documented } from '@go-go-golems/compiler-toolkit';
import { digest } from './system-facts.ts';
import { frame, frameHeader, unframe, type ArtifactLimits } from './world/artifact.ts';
import { programKey, type ProgramEntry } from './world/backend.ts';
import type { Span } from './world/core.ts';
import { imageFormat } from './world/image.ts';
import { resume, type Session } from './world/session.ts';
import { entries, id, row, text } from './world/wire.ts';
import type { World } from './world/world.ts';

const format = 'CTK-CL-FEEDBACK/1';
type Sample = Span & { calls: number };
const sample = row<Sample>({ file: text, start: id, end: id, calls: id });
const record = row({ image: text, programs: entries(id, entries(id, sample)) });
function noReferences(): never { throw Error('unexpected reference in Lisp feedback'); }

class FunctionCount {
  readonly id: number;
  readonly file: string;
  readonly start: number;
  readonly end: number;
  #calls = 0;
  constructor(id: number, span: Span) {
    this.id = id;
    this.file = span.file;
    this.start = span.start;
    this.end = span.end;
    Object.freeze(this);
  }
  get calls() { return this.#calls; }
  static add(count: FunctionCount, n: number) { count.#calls += n; }
  describe() {
    const { id, file, start, end, calls } = this;
    return { id, file, start, end, calls };
  }
}

export type ObservedFunction = Readonly<FunctionCount>;

class ProgramCount {
  readonly key: string;
  readonly ordinal: number;
  #calls = 0;
  #counts = new Map<string, FunctionCount>();
  #view = new Collection<string, ObservedFunction>('unknown lambda', this.#counts, f => String(f.id));
  constructor(key: string, ordinal: number) {
    this.key = key;
    this.ordinal = ordinal;
    Object.freeze(this);
  }
  get calls() { return this.#calls; }
  functions() { return this.#view; }
  describe() { return { key: this.key, ordinal: this.ordinal, calls: this.calls, functions: this.#view.describe() }; }

  static add(program: ProgramCount, id: number, span: Span, calls: number) {
    const key = String(id);
    let count = program.#counts.get(key);
    if (!count) program.#counts.set(key, count = new FunctionCount(id, span));
    FunctionCount.add(count, calls);
    program.#calls += calls;
  }
}

export type ObservedProgram = Readonly<ProgramCount>;
type Description = { image: string; calls: number; programs: number };

class Feedback extends Documented<Description> {
  #bytes: Uint8Array;
  #image: string;
  #limits: ArtifactLimits;
  #calls = 0;
  #counts = new Map<string, ProgramCount>();
  #view = new Collection<string, ObservedProgram>('unobserved program', this.#counts, p => p.key);

  constructor(bytes: Uint8Array, samples?: Uint8Array, limits: ArtifactLimits = {}) {
    super();
    frameHeader(imageFormat, bytes, limits.maxBytes);
    this.#bytes = new Uint8Array(bytes);
    this.#image = digest(this.#bytes);
    this.#limits = { ...limits };
    this.doc(({ params }) => ({ summary: 'Restore the same image and inspect ' + params.calls + ' recorded entries.' }));
    if (samples) {
      const saved = record.read(unframe(format, samples, limits), noReferences);
      if (saved.image !== this.#image) throw Error('feedback belongs to a different image');
      for (const [ordinal, functions] of saved.programs) {
        const program = this.#open(programKey(this.#image, ordinal), ordinal);
        if (!functions.size) throw Error('empty program in Lisp feedback');
        for (const [id, span] of functions) {
          if (span.start > span.end || !span.calls) throw Error('invalid observation in Lisp feedback');
          this.#add(program, id, span, span.calls);
        }
      }
    }
  }

  #open(key: string, ordinal: number) {
    const program = new ProgramCount(key, ordinal);
    this.#counts.set(key, program);
    return program;
  }

  #add(program: ProgramCount, id: number, span: Span, calls: number) {
    if (!Number.isSafeInteger(this.#calls + calls)) throw Error('Lisp feedback count overflow');
    this.#calls += calls;
    ProgramCount.add(program, id, span, calls);
  }

  /** One observed offer, independent of the cumulative count on the program. */
  record(entry: ProgramEntry): this {
    const key = entry.program;
    if (key === undefined) return this;
    let program = this.#counts.get(key);
    if (!program) {
      const ordinal = Number(key.slice(this.#image.length + 1));
      if (!Number.isSafeInteger(ordinal) || ordinal < 0 || key !== programKey(this.#image, ordinal))
        throw Error('entry belongs to a different image');
      program = this.#open(key, ordinal);
    }
    this.#add(program, entry.id, entry, 1);
    return this;
  }

  programs() { return this.#view; }
  describe(): Description { return { image: this.#image, calls: this.#calls, programs: this.#counts.size }; }
  protected settings() { return this.describe(); }

  restore(configure?: (session: Session) => void, world?: World) {
    return resume(this.#bytes, configure, this.#limits, world, this.#image);
  }

  /** Serialize observations only. Always restore from the original Lisp image. */
  save() {
    const programs = new Map<number, Map<number, Sample>>();
    for (const program of this.#view)
      programs.set(program.ordinal, new Map(program.functions().map(f => [f.id, f])));
    return frame(format, record.write({ image: this.#image, programs }, noReferences));
  }
}

export type { Feedback };

/** Prepare an image and optionally read previously recorded entry counts. */
export function feedback(bytes: Uint8Array, samples?: Uint8Array, limits?: ArtifactLimits) {
  return new Feedback(bytes, samples, limits);
}
