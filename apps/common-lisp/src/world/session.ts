import { Documented } from '@go-go-golems/compiler-toolkit';
import type { Backend } from './backend.ts';
import { bytecodeCompiler } from './bytecode.ts';
import type { Word } from './heap.ts';
import { Machine } from './machine.ts';
import type { Occurrence } from './reader.ts';
import { reader } from './reader.ts';
import { World } from './world.ts';

/** One synchronous evaluator. Results are borrowed until the next submission. */
export class Session extends Documented {
  readonly world: World;
  private readonly machine: Machine;
  private result: Word[] = [];
  private running = false;
  private backend?: Backend;
  private release?: () => void;

  constructor(world = new World()) {
    super();
    this.world = world;
    this.machine = new Machine(world);
    this.release = world.heap.roots(() => this.result);
    this.doc({ summary: 'Evaluate successive forms in one world. Retain words needed beyond the next evaluation.' });
  }
  /** Select a backend for future units. Existing functions retain their own code. */
  use(backend: Backend): this { this.backend = backend; return this; }
  close() {
    if (this.running) throw Error('cannot close an active session');
    this.release?.();
    this.release = undefined;
    this.result = [];
    this.machine.close();
  }
  describe() {
    return { ...this.machine.describe(), heap: this.world.heap.describe() };
  }
  private execute(form: Occurrence) {
    this.result = [];
    const graph = bytecodeCompiler(this.world, form);
    this.result = this.machine.run(graph, this.backend);
  }
  /** The reader owns the occurrence until execution finishes. */
  evaluate(source: string | Occurrence, file = '<string>'): readonly Word[] {
    if (!this.release) throw Error('session is closed');
    if (this.running) throw Error('session is already evaluating');
    this.running = true;
    this.result = [];
    try {
      if (typeof source === 'string') {
        const input = reader(this.world, source, file);
        try {
          for (let form = input.read(); form; form = input.read()) this.execute(form);
        } finally {
          input.close();
        }
      } else this.execute(source);
      return this.result.slice();
    } finally {
      this.running = false;
    }
  }
}
