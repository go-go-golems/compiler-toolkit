import { serviceClient } from './service-client'
import { lineChange, queryRows, textDraft } from '../eval-tools'

// The host appends one async function body to this disposable worker.
function start(run) {
  self.onmessage = async ({ data }) => {
    const { callId, id, base, project, docs, manual } = data
    const original = { 'app.js': base.code, ...base.files }
    const files = { 'app.js': project.code, ...project.files }
    const send = (kind, args = {}) =>
      self.postMessage({ kind, callId, ...args })
    let pending = false
    function ask(kind, args = {}): Promise<any> {
      if (pending) throw Error('Await one operation at a time')
      pending = true
      return new Promise((resolve) => {
        self.onmessage = ({ data }) => {
          pending = false
          resolve(data)
        }
        send(kind, args)
      })
    }
    function query(rows) {
      return {
        ...queryRows(rows, query),
        from: (app) => query(rows.filter((row) => row.from === app)),
      }
    }
    function snapshot() {
      const { 'app.js': code, ...modules } = files
      return { code, files: modules }
    }
    let version = 0,
      preview = data.preview
    const draft = {
      files: () => Object.keys(files),
      file(path: string) {
        if (typeof path !== 'string' || !Object.hasOwn(files, path))
          throw Error('Select a file from p.files()')
        return {
          ...textDraft(
            () => files[path],
            (text) => {
              if (files[path] === text) return
              files[path] = text
              delete docs[path]
              version++
              preview = false
            },
          ),
          doc(info) {
            docs[path] =
              typeof info === 'function'
                ? info({ path, source: files[path] })
                : info
            return this
          },
        }
      },
      diff: () =>
        Object.keys(files).flatMap((path) => {
          if (files[path] === original[path]) return []
          const { line, before, after } = lineChange(
            original[path],
            files[path],
          )
          return [{ path, line, removed: before.length, added: after.length }]
        }),
      async build() {
        const revision = version
        const summary = await ask('build', { project: snapshot() })
        return {
          ...summary,
          preview() {
            if (!summary.ok || version !== revision)
              throw Error('Build the current draft first')
            preview = true
            return { ...summary, preview: 'Requested for user review' }
          },
        }
      },
      trace: (fn?: string, program?: string) =>
        ask('trace', { fn, program, project: snapshot() }),
      bytecode: async () =>
        query(await ask('bytecode', { project: snapshot() })),
    }
    const os = {
      ...serviceClient((alias, method, input) =>
        ask('service', { alias, method, input }),
      ),
      help: () => manual,
      apps: {
        async open(app = id) {
          if (app !== id)
            throw Error('Only the attached project is available: ' + id)
          return draft
        },
      },
      processes: { list: () => ask('processes') },
      inspector: { requests: async () => query(await ask('requests')) },
    }
    let result = ''
    const log = (...args) => {
      const text = args
        .map((x) => (typeof x === 'string' ? x : JSON.stringify(x)))
        .join(' ')
      if (result) result += '\n'
      if (result.length + text.length > data.resultLimit)
        throw Error('Narrow the query to fit 16,000 characters including logs')
      result += text
    }
    try {
      const value = await run(os, log, { log, warn: log, error: log })
      if (pending)
        throw Error('Await the outstanding operation before returning')
      log(value ?? 'done')
      send('done', {
        project: snapshot(),
        preview,
        docs: JSON.stringify(docs),
        result,
      })
    } catch (error) {
      send('failed', { error: String(error) })
    }
  }
}
Object.assign(self, { start })
