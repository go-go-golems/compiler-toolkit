import { useState, useEffect, useMemo } from 'react'
import { Code, originsOf } from 'patchos/ui'
export function Live({ ctx, windows, input, trace, explore }) {
  const [chosen, pick] = useState(input?.window),
    [tab, select] = useState('State'),
    [data, set] = useState(),
    [error, note] = useState('')
  const current =
    windows.find((w) => w.id === chosen) ??
    windows.find((w) => w.program) ??
    windows[0]
  useEffect(() => {
    let live = true
    if (current)
      ctx
        .call('ui', 'inspect', { id: current.id })
        .then((row) => {
          if (live) {
            set(row)
            if (!row.assets?.length)
              select((tab2) => (tab2 === 'Assets' ? 'View IR' : tab2))
            note('')
          }
        })
        .catch((e) => {
          if (live) note(String(e))
        })
    return () => {
      live = false
    }
  }, [
    current?.id,
    current?.revision,
    current?.owner === ctx.owner ? null : current?.asyncRevision,
  ])
  return (
    <div className="programs fill">
      <div className="program-list">
        <small>RUNNING WINDOWS</small>
        {windows.map((w) => (
          <button
            key={w.id}
            className={w === current ? 'primary' : ''}
            onClick={() => pick(w.id)}
          >
            #{w.id} {w.title}
            <br />
            <small>
              {w.engine || w.renderer}{' '}
              {w.calls
                ? '· ' + w.calls + ' calls'
                : w.revision
                  ? '· r' + w.revision
                  : ''}
            </small>
          </button>
        ))}
      </div>
      <div className="page">
        {error ? (
          <p>{error}</p>
        ) : data?.id === current?.id && data?.ign ? (
          <ComponentProgram
            explore={data.owner === ctx.owner ? undefined : explore}
            trace={trace}
            key={data.id}
            data={data}
            source={input?.window === data.id}
          />
        ) : data?.id === current?.id && data?.view ? (
          <>
            <div className="bar">
              {[
                'State',
                'Widgets',
                'View IR',
                'Actions',
                ...(data.assets.length ? ['Assets'] : []),
                'CTK',
                'Source',
              ].map((k) => (
                <button
                  key={k}
                  className={tab === k ? 'primary' : ''}
                  onClick={() => select(k)}
                >
                  {k}
                </button>
              ))}
            </div>
            <Code
              key={data.id + '-' + tab}
              js={tab === 'Source'}
              value={
                tab === 'Source'
                  ? (data.source ?? 'No source included')
                  : tab === 'State'
                    ? {
                        window: data.id,
                        app: data.app,
                        version: data.version,
                        revision: data.revision,
                        transition: data.transition,
                        state: data.state,
                      }
                    : tab === 'Widgets'
                      ? data.widgets
                      : tab === 'View IR'
                        ? data.view
                        : tab === 'CTK'
                          ? data.analysis
                          : tab === 'Assets'
                            ? data.assets
                            : data.actions
              }
            />
            <output>
              {tab === 'CTK'
                ? data.analysis.verified + ' · ' + data.analysis.execution
                : '#' +
                  data.id +
                  ' · ' +
                  data.app +
                  ' · ' +
                  data.widgets.length +
                  ' mounted nodes · commit ' +
                  data.revision}
            </output>
          </>
        ) : (
          <p>
            {current?.renderer === 'React'
              ? 'Select a mounted program.'
              : 'Reading the current render…'}
          </p>
        )}
      </div>
    </div>
  )
}
function locate(wire, target) {
  const fn = wire.functions.find((f) => f.id === target?.fn)
  return {
    hasFunction: !!fn,
    file: fn?.file ?? wire.entry,
    line:
      target?.line ??
      (target?.offset === void 0
        ? fn?.declarationLine
        : fn?.positions.find(([offset]) => offset === target.offset)?.[2]),
  }
}
function ComponentProgram({ data, source, trace, explore }) {
  const wire = data.view.wire
  const [tab, select] = useState(source ? 'JSX' : 'Bytecode')
  const [file, chooseFile] = useState(wire.entry)
  const [target, focus] = useState()
  const [root, filterRoot] = useState()
  const { line } = locate(wire, target)
  const activations = data.activations ?? []
  function open(tab2, location) {
    focus(location)
    chooseFile(locate(wire, location).file)
    select(tab2)
  }
  const origins = useMemo(
    () => (tab === 'Bytecode' ? originsOf(data.ign) : null),
    [tab, data.ign],
  )
  const showLocation = tab === 'JSX' && (wire.files || target)
  const declaration = target && locate(wire, { fn: target.fn })
  const jsx = file ? wire.files?.[file] : wire.jsx
  const values = {
    JSX: jsx,
    Bytecode: data.view,
    'ign IR': data.ign,
    Calls: data.calls,
    Activity: activations,
    ...(data.assets.length ? { Assets: data.assets } : {}),
    Package: data.source,
  }
  return (
    <>
      <div className="bar">
        {explore && (
          <button
            onClick={() =>
              explore({ owner: data.owner, windowId: data.id, ...target })
            }
          >
            Explore ↗
          </button>
        )}
        {Object.keys(values).map((k) => (
          <button
            key={k}
            className={tab === k ? 'primary' : ''}
            onClick={() => select(k)}
          >
            {k}
          </button>
        ))}
      </div>
      {showLocation && (
        <div className="bar live-location">
          {wire.files && (
            <select
              aria-label="Source file"
              value={file}
              onChange={(e) => {
                chooseFile(e.target.value)
                focus(void 0)
              }}
            >
              {Object.keys(wire.files).map((name) => (
                <option key={name} value={name}>
                  {name}
                  {name === wire.entry && ' · entry'}
                </option>
              ))}
            </select>
          )}
          {target && (
            <>
              <small title={target.fn}>{target.fn}</small>
              {(target.offset !== void 0 || line) && (
                <code>
                  {[
                    target.offset !== void 0 && '@' + target.offset,
                    line && 'L' + line,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </code>
              )}
              <i />
              <button onClick={() => focus(void 0)}>Clear focus</button>
            </>
          )}
        </div>
      )}
      {tab === 'Activity' ? (
        <Activity
          trace={trace}
          wire={wire}
          events={activations}
          root={root}
          filter={filterRoot}
          open={open}
        />
      ) : tab === 'Calls' ? (
        <div className="process-table fill">
          <table>
            <thead>
              <tr>
                <th>Function</th>
                <th>ign operations</th>
                <th title="Includes resumes">Entries</th>
                <th title="Dynamic ign sites executed">Metered</th>
                <th title="Successful integer calls">i32</th>
                <th title="Traps resumed in the general Wasm export">
                  Bailouts
                </th>
              </tr>
            </thead>
            <tbody>
              {data.calls
                .slice()
                .sort((a, b) => b.calls - a.calls)
                .map((fn) => (
                  <tr key={fn.name}>
                    <td>
                      <button
                        title="Open ign IR"
                        onClick={() => open('ign IR', { fn: fn.name })}
                      >
                        <code>{fn.name}</code>
                      </button>
                    </td>
                    <td>{fn.instructions}</td>
                    <td>
                      <b>{fn.calls}</b>
                    </td>
                    <td>{fn.operations}</td>
                    <td>{fn.integer}</td>
                    <td>{fn.bailouts}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Code
          key={tab}
          live={
            tab === 'Bytecode' || tab === 'ign IR'
              ? {
                  target,
                  open,
                  origins,
                  calls: new Map(data.calls.map((f) => [f.name, f.calls])),
                  declaration:
                    declaration?.line && jsx
                      ? {
                          file: file ?? 'JSX',
                          line: declaration.line,
                          text:
                            jsx.split('\n')[declaration.line - 1]?.trim() ?? '',
                        }
                      : void 0,
                }
              : void 0
          }
          sourceLine={tab === 'JSX' ? line : void 0}
          value={values[tab] ?? 'No source included'}
          js={tab === 'JSX' || tab === 'Package'}
        />
      )}
      <output>
        #{data.id} · {data.app} · Wasm · {data.wasm.bytes} B ·{' '}
        {data.wasm.source}{' '}
        {data.wasm.shared ? '· reused' : data.wasm.compileMs.toFixed(1) + ' ms'}{' '}
        · link {data.wasm.linkMs.toFixed(1)} ms · {data.calls.length} functions
        · {data.calls.reduce((n, f) => n + f.calls, 0)} entries
      </output>
    </>
  )
}
function Activity({ wire, events, root, filter, open, trace }) {
  const rows = root === void 0 ? events : events.filter((e) => e.root === root)
  return (
    <div className="live-activity page fill">
      <div className="bar">
        {root === void 0 ? (
          <small>Choose a root to isolate related events</small>
        ) : (
          <button onClick={() => filter()}>Clear root {root}</button>
        )}
        <i />
        <small>
          {rows.length} {rows.length === 1 ? 'event' : 'events'} · newest first
        </small>
      </div>
      {!rows.length ? (
        <p>
          {root === void 0
            ? 'Run an async handler, a generator or a service call in the selected window.'
            : 'This root has left the recorded history.'}
        </p>
      ) : (
        <div className="fill">
          <table>
            <thead>
              <tr>
                <th title="Milliseconds since the window opened">Time · ms</th>
                <th>Root</th>
                <th>Phase</th>
                <th>Activation · function</th>
                <th>Origin</th>
              </tr>
            </thead>
            <tbody>
              {rows
                .slice()
                .reverse()
                .map((event) => {
                  const { fn, offset, phase, id, parent } = event
                  const { file, line, hasFunction } = locate(wire, event)
                  return (
                    <tr key={event.sequence}>
                      <td>
                        <time>{event.ms.toFixed(1)}</time>
                        {event.phase === 'leave' && (
                          <small title="Inclusive wall time, including debugger suspension">
                            {event.activeMs.toFixed(2)} active ·{' '}
                            {event.waitingMs.toFixed(2)} waiting
                          </small>
                        )}
                      </td>
                      <td>
                        <button
                          title="Show events with the same request root"
                          aria-pressed={root === event.root}
                          onClick={() =>
                            filter(root === event.root ? void 0 : event.root)
                          }
                        >
                          {event.root}
                        </button>
                      </td>
                      <td>
                        <strong data-phase={phase}>{phase}</strong>
                        <small>
                          {[event.purpose, event.outcome]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                      </td>
                      <td>
                        {!!id && (
                          <small>
                            {parent !== void 0 && '#' + parent + ' → '}#{id}
                          </small>
                        )}
                        {phase === 'call' && (
                          <b>
                            {event.service}.{event.method}{' '}
                            {event.request && (
                              <button
                                title="Open request"
                                onClick={() => trace(event.request)}
                              >
                                #{event.request}
                              </button>
                            )}
                          </b>
                        )}
                        {hasFunction ? (
                          <button
                            className="live-function"
                            title="Open function in ign IR"
                            onClick={() => open('ign IR', event)}
                          >
                            {fn}
                          </button>
                        ) : (
                          fn
                        )}
                      </td>
                      <td>
                        {offset !== void 0 && hasFunction && (
                          <button
                            title={'Open bytecode at offset ' + offset}
                            onClick={() => open('Bytecode', event)}
                          >
                            @{offset}
                          </button>
                        )}
                        {line !== void 0 && (
                          <button
                            title={
                              'Open ' + (file ?? 'JSX') + ' at line ' + line
                            }
                            onClick={() => open('JSX', event)}
                          >
                            L{line}
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
