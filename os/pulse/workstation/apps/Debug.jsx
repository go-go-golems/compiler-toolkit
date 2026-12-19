import { useState } from 'react'
import { Code } from 'patchos/ui'

export default function Debug({
  ctx,
  snapshot,
  session,
  save,
  trace,
  explore,
}) {
  const [selected, pick] = useState()
  const [problem, note] = useState('')
  const { debug } = snapshot
  const targets = [...snapshot.background, ...snapshot.windows].filter(
    (t) => t.debug && t.owner !== ctx.owner,
  )
  const target = targets.find((t) => t.owner === debug?.target)
  async function send(method, owner) {
    try {
      note('')
      const result = await ctx.call('debug', method, { owner })
      if (method === 'attach') save(result)
      if (method === 'detach') save(null)
      pick(undefined)
    } catch (e) {
      note(String(e))
    }
  }
  if (!target || session?.owner !== target.owner)
    return (
      <div className="page">
        <div className="bar">
          <strong>Attach to a debug build</strong>
          <i />
          <small>app(id).debug()</small>
        </div>
        <p>
          Attach to Picture Summary, then run pictures in Terminal. Return here
          to step the handler.
        </p>
        {targets.map((t) => (
          <div key={t.owner} className="bar">
            <small>PID {t.owner}</small>
            <strong>{t.title}</strong>
            <code>{t.endpoint ?? t.app}</code>
            <i />
            <button className="primary" onClick={() => send('attach', t.owner)}>
              Attach
            </button>
          </div>
        ))}
        <p>
          Async handlers pause at statement boundaries. Synchronous functions
          record locations without pausing. Detach to clear captured local
          values.
        </p>
        {problem && <p>{problem}</p>}
      </div>
    )
  const frames = debug.frames
  const lines = frames.filter((f) => f.file)
  const row =
    lines.find((f) => f.seq === selected) ?? debug.paused ?? lines.at(-1)
  const index = lines.indexOf(row)
  const end = frames.findLast(
    (f) => f.activation === row?.activation && f.phase === 'leave',
  )
  const source = session.sources[row?.file ?? Object.keys(session.sources)[0]]
  return (
    <div className="page">
      <div className="bar">
        <strong>{target.title}</strong>
        <small>PID {target.owner}</small>
        <b className="debug-state">
          {debug.paused
            ? 'Paused at L' + debug.paused.line
            : debug.armed
              ? 'Waiting for async statement'
              : 'Recording'}
        </b>
        <i />
        {row && (
          <button
            onClick={() =>
              explore({
                owner: target.owner,
                windowId: target.id,
                fn: row.fn,
                line: row.line,
                file: row.file,
              })
            }
          >
            Explore ↗
          </button>
        )}
        <button
          className="primary"
          disabled={!debug.paused}
          onClick={() => send('step')}
        >
          Step
        </button>
        <button onClick={() => send(debug.armed ? 'resume' : 'pause')}>
          {debug.armed ? 'Continue' : 'Break next'}
        </button>
        <button onClick={() => send('detach')}>Detach</button>
      </div>
      {problem && <p>{problem}</p>}
      <div className="splitter fill">
        <div className="page fill">
          <div className="bar">
            <strong>{row?.file ?? 'Source'}</strong>
            <small>
              {row
                ? 'L' +
                  row.line +
                  ' · ' +
                  row.fn +
                  ' · ' +
                  row.ms.toFixed(1) +
                  ' ms'
                : ''}
            </small>
            <i />
            {row?.request > 0 && (
              <button onClick={() => trace(row.request)}>
                Request #{row.request}
              </button>
            )}
          </div>
          <Code js value={source ?? ''} sourceLine={row?.line} />
        </div>
        <div className="page debug-panel">
          <div className="bar">
            <strong>Locals</strong>
            <i />
            <small>
              {row?.activation ? 'Activation ' + row.activation : ''}
            </small>
          </div>
          {row ? (
            <Code value={row.locals} />
          ) : (
            <p>Run an action in the target application or its client.</p>
          )}
          <div className="bar">
            <strong>History</strong>
            <i />
            <button
              disabled={index <= 0}
              onClick={() => pick(lines[index - 1].seq)}
            >
              Previous
            </button>
            <button
              disabled={index < 0 || index >= lines.length - 1}
              onClick={() => pick(lines[index + 1].seq)}
            >
              Next
            </button>
            <button onClick={() => pick(undefined)}>Latest</button>
          </div>
          {end && (
            <small title="Elapsed wall time includes nested calls and paused time">
              {end.activeMs.toFixed(2)} ms active · {end.waitingMs.toFixed(2)}{' '}
              ms suspended
            </small>
          )}
          <div className="fill debug-log">
            {frames
              .slice()
              .reverse()
              .map((f) => (
                <button
                  key={f.seq}
                  aria-pressed={f.seq === row?.seq}
                  disabled={!f.file && !f.request}
                  onClick={() => (f.file ? pick(f.seq) : trace(f.request))}
                >
                  <small>{f.ms.toFixed(1)} ms</small> <span>{f.fn}</span>
                  <b>
                    {f.file ? 'L' + f.line : (f.outcome ?? '#' + f.request)}
                  </b>
                </button>
              ))}
          </div>
        </div>
      </div>
    </div>
  )
}
