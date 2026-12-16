import { queryRows, textDraft } from './eval-tools'
// Loaded as a Blob with a single async function body appended by the host.
function start(run) {
  self.onmessage = async ({ data }) => {
    const {
      bank,
      report,
      docs,
      values,
      selection,
      api,
      measurement,
      sites,
      wire,
      playing,
    } = data
    let source = data.source
    const logs: string[] = []
    const log = (...args) =>
      logs.push(
        args
          .map((x) => (typeof x === 'string' ? x : JSON.stringify(x)))
          .join(' '),
      )
    const intent: any = { params: {} }
    let pending = false
    function test(kind, options = {}) {
      if (pending) throw Error('Await one test at a time')
      pending = true
      return new Promise((resolve, reject) => {
        self.onmessage = ({ data }) => {
          pending = false
          data.error ? reject(Error(data.error)) : resolve(data)
        }
        self.postMessage({ kind, source, options })
      })
    }
    function query(rows) {
      return {
        ...queryRows(rows, query),
        stage: (name) => query(rows.filter((r) => r.stage === name)),
        follow: (edge = 'inputs') =>
          query(
            [...new Set<number>(rows.flatMap((row) => row[edge] || []))].map(
              (i) => report.rows[i],
            ),
          ),
        select() {
          if (!rows.length) throw Error('Empty selection')
          intent.row = rows[0].id
          return this
        },
      }
    }
    const annotations: any = {}
    const lab = {
      os: data.os,
      api,
      docs,
      values,
      report,
      sites,
      wire,
      selection,
      measurement,
      playing,
      presets: () => bank.map((x) => x.name),
      example(name) {
        const p = bank.find((x) => x.name === name)
        if (!p) throw Error('Unknown example ' + name)
        return p.code
      },
      draft: {
        ...textDraft(
          () => source,
          (text) => {
            source = text
          },
        ),
        doc(info) {
          annotations.draft =
            typeof info === 'function' ? info({ source, values }) : info
          return this
        },
      },
      ir: (id = selection?.id) => query(id == null ? [] : [report.rows[id]]),
      rows: () => query(report?.rows || []),
      display(view) {
        intent.view = view
        return this
      },
      set(name, value) {
        intent.params[name] = value
        return this
      },
      compile: () => test('compile'),
      benchmark: (values = {}) => test('benchmark', values),
      profile: (values = {}) => test('profile', values),
      fragment(fn) {
        Object.assign(this, fn(this))
        return this
      },
    }
    try {
      const result = await run(lab, log, { log, warn: log, error: log })
      if (pending) throw Error('Await the outstanding test before returning')
      const text = JSON.stringify(result, (_, x) =>
        x === lab || x === lab.draft ? '[builder]' : x,
      )
      self.postMessage({
        kind: 'done',
        intent,
        source,
        annotations,
        result: [...logs, text ?? 'done'].join('\n'),
      })
    } catch (e) {
      self.postMessage({ kind: 'failed', error: String(e) })
    }
  }
}
Object.assign(self, { start })
