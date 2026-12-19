// Contract test for section 6. Only declarations and compile-time examples.
// The compiler does not yet export the proposed runtime plan.
import { Collection, Documented } from '@go-go-golems/compiler-toolkit';
import { Session, World, type Heap, type HeapOptions } from '@go-go-golems/ctk-common-lisp';

type Range = 'whole' | 'suffix'
type Summary = { name: string, range: Range, scanner: string }
type Pressure = Readonly<{
  reason: 'capacity' | 'reservation'
  requestedWords: number
  oldWords: number
  youngWords: number
  capacityWords: number
}>
interface Domain<R extends Range> { readonly range: R }
interface Scanner<R extends Range> extends Documented {
  readonly range: R
  readonly name: string
}
interface Cycle<R extends Range> extends Documented<Summary> {
  readonly name: string
  readonly range: R
  scan(engine: Scanner<R>): this
  when(this: Cycle<'suffix'>, decide: (p: Pressure) => boolean): this
  describe(): Summary
}
type AnyCycle = Cycle<'whole'> | Cycle<'suffix'>
interface Plan extends Documented {
  use(...parts: Array<(p: Plan) => void>): this
  cycle<R extends Range>(
    name: string, area: Domain<R>, define: (c: Cycle<R>) => void
  ): this
  cycles(): Collection<string, AnyCycle>
  build(): { open(settings?: HeapOptions): Heap }
}

declare const gc: {
  plan(name: string): Plan
  whole: Domain<'whole'>
  suffix: Domain<'suffix'>
}
declare const portable: { full: Scanner<'whole'>, young: Scanner<'suffix'> }
declare const node: { full: Scanner<'whole'> }

const full = (p: Plan) =>
  p.cycle('full', gc.whole, c => c.scan(portable.full))

const standard = gc.plan('standard')
  .use(full)
  .doc({ summary: 'Exact full tracing with stable handles.' })

const allocation = standard.build()
const world = new World(allocation.open())
const session = new Session(world)

const nursery = (p: Plan) =>
  p.cycle('recent', gc.suffix, c => c
    .scan(portable.young)
    .when(pressure => pressure.reason === 'capacity')
    .doc(({ params }) => ({
      summary: 'Trace new objects with ' + params.scanner,
      detail: 'All survivors become mature after the slide.'
    })))

const mixed = gc.plan('service').use(full, nursery)
const fallback = mixed.cycles().get('full')
if (fallback.range === 'whole') fallback.scan(node.full)

const compiled = mixed.build()
const a = compiled.open()
const b = compiled.open()

mixed.cycles().describe()
mixed.cycles().filter(c => c.range === 'suffix').map(c => c.help())
mixed.cycles().get('recent').help({ stage: 'service' })
a.describe()

export { session, b }

// A public caller cannot install a young-only engine on the full domain.
standard.cycle('wrong', gc.whole, c => {
  // @ts-expect-error the suffix scanner cannot see the entire heap
  c.scan(portable.young)
  // @ts-expect-error the full fallback is unconditional
  c.when(() => true)
})
// @ts-expect-error a pressure predicate must decide synchronously
mixed.cycle('async', gc.suffix, c => c.when(async () => true))
