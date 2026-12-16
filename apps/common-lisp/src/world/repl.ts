import { list } from './list.ts';
import { printer } from './printer.ts';
import { Session } from './session.ts';
import type { Word } from './heap.ts';

/** Interactive input may end in a partial form. Only that suffix is retried. */
export class Repl {
  readonly session: Session;
  private pending = '';
  constructor(session = new Session()) {
    this.session = session;
    const { world } = session;
    for (const name of ['*', '**', '***', '/', '//', '///', '+', '++', '+++', '-']) {
      const symbol = world.symbol(world.cl(name));
      symbol.special = true;
      if (!symbol.value.bound) symbol.value.set(world.nil);
    }
  }

  get incomplete() { return !!this.pending; }

  private remember(prefix: string, word: Word) {
    const { world } = this.session;
    const cell = (n: number) => world.symbol(world.cl(prefix.repeat(n))).value;
    cell(3).set(cell(2).get());
    cell(2).set(cell(1).get());
    cell(1).set(word);
  }

  submit(line: string, write: (s: string) => void) {
    const { world } = this.session;
    const platform = this.session.platform();
    platform.record(line + '\n');
    const source = this.pending + line + '\n';
    this.pending = '';
    const input = this.session.source(source, '<repl>');
    const output = printer(world);
    try {
      for (;;) {
        const start = input.offset;
        let form;
        try {
          form = input.read();
        } catch (error) {
          if (!input.incomplete) throw error;
          this.pending = source.slice(start);
          break;
        }
        if (!form) break;
        world.symbol(world.cl('-')).value.set(form.value);
        const values = this.session.evaluate(form);
        this.remember('+', form.value);
        this.remember('*', values[0] ?? world.nil);
        this.remember('/', list(world.heap, values));
        for (const value of values) {
          const text = output.print(value, 'escape');
          write(text);
          platform.record(text + '\n');
        }
      }
    } finally {
      input.close();
    }
  }
}
