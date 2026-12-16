// Only finished declarations cross the broker. Fragments execute at the call site.
export type Doc = { title?: string; summary?: string; [key: string]: unknown }
type Node = { name: string; doc?: Doc }
type Method = Node & { input?: unknown; output?: unknown }
export type Slot = Node & {
  dialect: string
  entry: { name: string; args: string[]; returns: string }
  imports: string[]
  limits: Record<string, number>
  languages: string[]
  examples: Example[]
}
export type Example = {
  title: string
  language: string
  source: unknown
  input: any
  params?: Slider[]
}
export type Slider = {
  key: string
  min: number
  max: number
  step: number
  value: number
  doc?: Doc
}
export type Contract = Node & {
  methods: Method[]
  events: (Node & { payload: string })[]
  programs: Slot[]
}

export function compose<T extends { doc?: Doc }, B extends object>(
  node: T,
  methods: B,
) {
  const api = {
    ...methods,
    doc(info: Doc | string | ((current: T) => Doc | string)) {
      const value =
        typeof info === 'function' ? info(structuredClone(node)) : info
      node.doc = typeof value === 'string' ? { summary: value } : value
      return this
    },
    use(fragment: (builder: typeof api) => unknown) {
      fragment(this)
      return this
    },
  }
  return api
}

function method(m: Method) {
  return compose(m, {
    takes(input: unknown) {
      m.input = input
      return this
    },
    returns(output: unknown) {
      m.output = output
      return this
    },
  })
}
function slot(s: Slot) {
  return compose(s, {
    accepts(dialect: string) {
      s.dialect = dialect
      return this
    },
    entry(name: string, args: string[], returns: string) {
      s.entry = { name, args, returns }
      return this
    },
    imports(names: string[]) {
      s.imports = names
      return this
    },
    limits(bounds: Record<string, number>) {
      s.limits = bounds
      return this
    },
    frontend(language: string, examples: Omit<Example, 'language'>[]) {
      s.languages.push(language)
      s.examples.push(...examples.map((example) => ({ ...example, language })))
      return this
    },
  })
}

export function contract(name: string) {
  const spec: Contract = { name, methods: [], events: [], programs: [] }
  return compose(spec, {
    method(name: string, configure: (m: ReturnType<typeof method>) => unknown) {
      const child = { name }
      configure(method(child))
      spec.methods.push(child)
      return this
    },
    event(name: string, payload: string) {
      spec.events.push({ name, payload })
      return this
    },
    program(name: string, configure: (p: ReturnType<typeof slot>) => unknown) {
      const child: Slot = {
        name,
        dialect: '',
        entry: { name: '', args: [], returns: '' },
        limits: {},
        imports: [],
        languages: [],
        examples: [],
      }
      configure(slot(child))
      spec.programs.push(child)
      return this
    },
    build: () => structuredClone(spec),
  })
}
export function slider(key: string, configure: Function) {
  const s: Slider = { key, min: 0, max: 0, step: 0, value: 0 }
  configure(
    compose(s, {
      slider(min: number, max: number, step: number, value: number) {
        Object.assign(s, { min, max, step, value })
        return this
      },
    }),
  )
  return s
}

export const programRights = [
  'compile',
  'simulate',
  'install',
  'active',
  'profile',
  'events',
  'unload',
]
export const serviceRights = {
  catalog: ['list', 'describe'],
  scheduler: [...programRights, 'trace'],
  synth: programRights,
}
