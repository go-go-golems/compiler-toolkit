import { broker, service, retireService } from './runtime'
import { startProgram } from './ReactSession'
import { requireThat as check } from '../os/kernel'

const tasks = new Map<number, any>()

export function stopAll() {
  for (const task of tasks.values()) task.api.close()
}
export function taskFor(id: number) {
  return tasks.get(id)
}
export function backgroundRows() {
  return [...tasks.values()].map(
    ({ api, app, endpoint, pending, session }) => ({
      owner: api.owner.id,
      title: app.title,
      app: app.bundle.manifest.id,
      generation: app.generation,
      endpoint,
      pending,
      debug: app.bundle.manifest.debug === true,
      calls: session.count(),
      engine: session.engine,
      requires: app.bundle.manifest.requires,
      methods: app.bundle.manifest.service.methods,
    }),
  )
}
export function startService(app, api, directory, ready) {
  const { bundle } = app
  const { name, methods, program } = bundle.manifest.service
  const endpoint = 'service:' + name
  try {
    check(!broker.available(endpoint), 'Already running · ' + endpoint)
    const executable = bundle.programs.find((p) => p.name === program)
    const session = startProgram({
      executable,
      ready,
      bundle,
      api,
      directory,
      input: null,
    })
    const task = { app, api, session, endpoint, pending: 0 }
    service(
      endpoint,
      Object.fromEntries(
        methods.map((method) => [
          method,
          async (args, context) => {
            task.pending++
            try {
              return structuredClone(
                await session.invoke(method, args, context),
              )
            } finally {
              task.pending--
            }
          },
        ]),
      ),
      bundle.manifest.service.description,
    )
    tasks.set(api.owner.id, task)
    api.cleanup.add(() => {
      retireService(endpoint)
      tasks.delete(api.owner.id)
    })
    return { api }
  } catch (e) {
    api.close()
    throw e
  }
}
