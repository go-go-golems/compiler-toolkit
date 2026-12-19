import { Code, association } from 'patchos/ui'
import { useEffect, useState, useRef } from 'react'
export default function Terminal({ os }) {
  const [programs, list] = useState([])
  useEffect(() => {
    os.call('registry', 'programs', { dialect: 'pipe/1' })
      .then(list)
      .catch((e) => say(String(e)))
  }, [])
  const [text, edit] = useState('ls | name "Welcome"'),
    [data, set] = useState({ rows: [] }),
    [status, say] = useState('Type help for commands'),
    [wire, toggle] = useState(false)
  const running = useRef(0)
  const [history, save] = useState([]),
    index = useRef(0)
  async function run(input) {
    const generation = ++running.current
    if (typeof input === 'string') {
      save([...history, input])
      index.current = history.length + 1
    }
    say('Running')
    try {
      if (input === 'pictures') {
        const summary = await os.call('pictures', 'summarize')
        if (generation === running.current) {
          toggle(false)
          set({ rows: [summary] })
          say(
            'Picture Summary · request ' +
              summary.serial +
              ' · ' +
              summary.count +
              (summary.count === 1 ? ' image · ' : ' images · ') +
              summary.bytes +
              ' B',
          )
        }
        return
      }
      const result = await os.call('workflow', 'run', { input })
      if (generation === running.current) {
        if (result.open)
          await os.call('launcher', 'open', {
            title: association(result.open),
            id: result.open.id,
          })
        if (generation !== running.current) return
        set(result)
        say(
          result.rows.length +
            (result.rows.length === 1 ? ' record' : ' records'),
        )
        toggle(false)
      }
    } catch (e) {
      if (generation === running.current) say(String(e))
    }
  }
  return (
    <div className="page">
      <form
        className="bar"
        onSubmit={(e) => {
          e.preventDefault()
          run(text)
        }}
      >
        <strong>❯</strong>
        <input
          style={{ flex: 1, maxWidth: 'none', fontFamily: 'monospace' }}
          aria-label="Command"
          value={text}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
            e.preventDefault()
            index.current = Math.max(
              0,
              Math.min(
                history.length,
                index.current + (e.key === 'ArrowUp' ? -1 : 1),
              ),
            )
            edit(history[index.current] ?? '')
          }}
        />
        <button className="primary">Run</button>
        <button
          type="button"
          onClick={() => {
            running.current++
            os.call('workflow', 'cancel', {}).catch((e) => say(String(e)))
            say('Cancelled')
          }}
        >
          Cancel
        </button>
      </form>
      <div className="bar">
        {['help', 'ls', 'services', 'pictures'].map((k) => (
          <button
            key={k}
            onClick={() => {
              edit(k)
              run(k)
            }}
          >
            {k}
          </button>
        ))}
        {programs.map((p, i) => (
          <button key={i} onClick={() => run(p)}>
            {p.name} · pipe
          </button>
        ))}
        <i />
        <button disabled={!data.plan} onClick={() => toggle(!wire)}>
          {wire ? 'Output' : 'Plan'}
        </button>
        <button
          onClick={() =>
            os
              .call('launcher', 'download', {
                name: 'results.json',
                data: JSON.stringify(data.rows),
              })
              .catch((e) => say(String(e)))
          }
        >
          Export
        </button>
      </div>
      <div className="fill console">
        {!wire && data.rows.every((x) => typeof x === 'string') ? (
          <pre>{data.rows.join('\n')}</pre>
        ) : (
          <Code value={wire ? data.plan : data.rows} />
        )}
      </div>
      <output>{status}</output>
    </div>
  )
}
