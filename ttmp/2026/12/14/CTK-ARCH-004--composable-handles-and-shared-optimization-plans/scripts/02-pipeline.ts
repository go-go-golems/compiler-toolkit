/** Ordinary sequential execution. Occurrence identity belongs to the definition. */
export class Pipeline<C = undefined> extends Plan<Applicable, C, 'pipeline'> implements Applicable {
  declare readonly ir: Module<any>['ir'] | undefined;
  declare private readonly defaults: C;
  private next = 0;
  constructor(name: string, ir: Module<any>['ir'] | undefined, defaults: C) {
    super(name);
    this.ir = ir;
    this.defaults = defaults;
    return strict(this, t => `pipeline ${t.name}`);
  }
  protected check(_anchor: Step<Applicable, C, 'pipeline'>, pass: Applicable) { check(pass, 'pipeline edit'); }
  protected passHelp(pass: Applicable, selection?: Selection) {
    return pass instanceof Documented ? pass.help(selection) : { summary: pass.name };
  }
  step(id: string, pass: Applicable): this {
    this.add(id, check(pass, 'pipeline.step(…)'), 'pipeline');
    this.next++;
    return this;
  }
  use(...items: (Applicable | ((plan: this) => void))[]): this {
    for (const item of items) {
      if (typeof item === 'function') super.use(item);
      else this.step(`${this.next}:${check(item, 'pipeline.use(…)').name}`, item);
    }
    return this;
  }
  derive(name: string): Pipeline<C> {
    const result = new Pipeline(name, this.ir, this.defaults);
    this.copyTo(result, p => p instanceof Pipeline ? p.derive(p.name) : p);
    result.next = this.next;
    return result;
  }
  seal(): this {
    for (const step of this.steps()) {
      const p = step.pass;
      if (p instanceof Pipeline && !Object.isFrozen(p)) step.replace(p.derive(p.name).seal());
    }
    return super.seal();
  }
  active(context: C = this.defaults) { return this.bind(context).filter(s => s.enabled); }
  run<T extends Module<any> | Fn<any>>(target: T, context: C = this.defaults, observe?: ObserveStep): T {
    if (this.ir && target.ir !== this.ir)
      throw new TypeError(`pipeline ${this.name} expects ${this.ir.name}, got ${target.ir.name}`);
    for (const { id, pass } of this.active(context)) withSlot(id, () => {
      if (observe) observe(pass, changes(pass, target));
      else pass.applyTo(target);
    }, true);
    return target;
  }
  applyTo<T extends Module<any> | Fn<any>>(target: T, observe?: ObserveStep): T {
    return this.run(target, this.defaults, observe);
  }
}

export function pipeline(name: string, ir?: Module<any>['ir']): Pipeline;
export function pipeline<C>(name: string, ir: Module<any>['ir'] | undefined, defaults: C): Pipeline<C>;
export function pipeline<C>(name: string, ir?: Module<any>['ir'], defaults?: C) {
  return new Pipeline(name, ir, defaults);
}
