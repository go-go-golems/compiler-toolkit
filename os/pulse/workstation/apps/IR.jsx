import {
  dump,
  yamlMode,
  parse,
  Listing,
  Graph,
  linkedRows,
  Why,
  Editor,
  filter,
} from 'patchos/ui'
import { useState, useEffect, useRef } from 'react'
export default function IR({ os, input }) {
  const [text, edit] = useState(() =>
      dump(JSON.parse(input?.wire ?? filter())),
    ),
    [result, set] = useState(),
    [stage, show] = useState('Code'),
    [focus, select] = useState(),
    [fn, setFn] = useState('process'),
    [pin, setPin] = useState(),
    [msg, say] = useState(''),
    [graph, toggle] = useState(true)
  const pending = useRef(null)
  useEffect(() => () => pending.current?.abort(), [])
  async function run(profile = false) {
    pending.current?.abort()
    const a = (pending.current = new AbortController())
    try {
      say('Compiling…')
      const x = await os.call('compiler', 'compile', {
        wire: JSON.stringify(parse(text, { maxAliasCount: 0 })),
        profile,
      })
      if (a.signal.aborted) return
      set(x)
      select(x.report.rows.find((r) => r.fn === 'process'))
      setPin(null)
      setFn('process')
      show(profile ? 'Mid' : 'Pulse')
      say(
        x.bytes.length +
          ' B Wasm · ' +
          x.report.compileMs.toFixed(2) +
          ' ms compile · ' +
          x.metrics.blocks +
          ' blocks / 1 s at 48 kHz · ' +
          (profile
            ? 'Instrumented block counts'
            : x.metrics.ms.toFixed(2) + ' ms offline render') +
          ' · peak ' +
          x.metrics.peak.toFixed(3),
      )
    } catch (e) {
      if (!a.signal.aborted) say(String(e))
    }
  }
  const related = result ? linkedRows(result.report, focus) : new Set()
  const trace = {
    ...result,
    id: 1,
    measurement: result?.metrics,
    fn,
    setFn,
    focus,
    choose: (r) => {
      select(r)
      setFn(r.fn)
    },
    related,
    matches: [...related],
    sites: {},
    pin,
    setPin,
    open: show,
  }
  return (
    <div className="page ir">
      <div className="bar">
        <button className="primary" onClick={() => run()}>
          Compile & measure
        </button>
        <button onClick={() => run(true)}>Profile</button>
        <i />
        {['Code', 'Pulse', 'Mid', 'Wasm'].map((k) => (
          <button
            className={stage === k ? 'primary' : ''}
            key={k}
            disabled={k !== 'Code' && !result}
            onClick={() => show(k)}
          >
            {k}
          </button>
        ))}
        <button onClick={() => toggle(!graph)}>
          {graph ? 'Why?' : 'Graph'}
        </button>
      </div>
      {stage === 'Code' ? (
        <div className="editor">
          <Editor
            js={false}
            language={yamlMode}
            label="Pulse YAML"
            preset="filter"
            text={text}
            edit={(v) => {
              pending.current?.abort()
              edit(v)
              set(null)
              say('Edited · compile to inspect')
            }}
            docs={[]}
            sites={{}}
            pick={() => {}}
          />
        </div>
      ) : (
        <div className="splitter fill">
          <div className="page">
            <Listing key={stage} stage={stage} ctx={trace} />
          </div>
          <div className="page">
            {graph ? <Graph ctx={trace} /> : <Why ctx={trace} />}
          </div>
        </div>
      )}
      <output>
        {msg || 'Pulse YAML · verified in a disposable compiler worker'}
      </output>
    </div>
  )
}
