import {
  contract,
  compose,
  slider,
  type Contract,
  type Doc,
  type Slider,
} from './contracts'
import { score } from './sdk'

// The same client runs in CTK application sessions and the disposable eval worker.
export function serviceClient(
  call: (alias: string, method: string, input: any) => Promise<any>,
) {
  return {
    services: { contract, score, list: () => call('catalog', 'list', {}) },
    async service(name: string) {
      const spec: Contract & { granted: string[] } = await call(
        'catalog',
        'describe',
        { name },
      )
      const send = (method: string, input = {}) => call(name, method, input)
      function instance(id: number) {
        return {
          id,
          profile: () => send('profile', { id }),
          events: () => send('events', { id }),
          replace: async (preview) => activate(preview.id, id),
          unload: () => send('unload', { id }),
        }
      }
      async function activate(simulation: number, previous?: number) {
        const { id } = await send('install', { simulation, previous })
        return instance(id)
      }
      function program(key: string) {
        const p = spec.programs.find((x) => x.name === key)
        if (!p)
          throw Error(
            'Choose a program on ' +
              name +
              ': ' +
              spec.programs.map((x) => x.name).join(', '),
          )
        const slot = p
        function source(language: string, source: unknown) {
          if (!slot.languages.includes(language))
            throw Error('Choose a language: ' + slot.languages.join(', '))
          const draft: {
            slot: string
            language: string
            source: unknown
            params: Slider[]
            doc?: Doc
          } = { slot: key, language, source, params: [] }
          return compose(draft, {
            param(key: string, configure: Function) {
              draft.params.push(slider(key, configure))
              return this
            },
            async compile() {
              const reply = await send('compile', draft)
              const { id, ir, diagnostic } = reply
              const trace = (fn = slot.entry.name) =>
                send('trace', { build: id, fn })
              return {
                ok: !!id,
                id,
                doc: reply.doc,
                params: reply.params,
                diagnostics: () => (diagnostic ? [diagnostic] : []),
                ir: () => ir,
                ...(slot.dialect === 'ctk-js/1'
                  ? {
                      trace,
                      graph: async () => (await trace()).steps[0].snap.blocks,
                    }
                  : {}),
                async simulate(input) {
                  const preview = await send('simulate', { build: id, input })
                  return {
                    ...preview,
                    review: () => ({ install: () => activate(preview.id) }),
                  }
                },
              }
            },
          })
        }
        return {
          source,
          languages: () => slot.languages,
          signature: () => slot.entry,
          imports: () => slot.imports,
          active: async () => {
            const current = await send('active')
            return current ? instance(current.id) : null
          },
        }
      }
      return {
        program,
        describe: () => spec,
        programs: () => spec.programs,
        examples: () => spec.programs.flatMap((p) => p.examples),
        complete: (prefix = '') =>
          [...spec.methods, ...spec.events, ...spec.programs].filter((x) =>
            x.name.startsWith(prefix),
          ),
      }
    },
  }
}
