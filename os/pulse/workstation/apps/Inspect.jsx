import Performance from './Performance.jsx'
import Debug from './Debug.jsx'
import { Live } from './Live.jsx'
import { isProgram, changes, summarize } from 'patchos/ui'
import { useState, useEffect, useRef } from 'react'
import { Code, PackageData, Explorer } from 'patchos/ui'
function Processes({ snapshot, ctx, refresh, explore }) {
  const workers = snapshot.windows.filter((w) => w.realm === 'Worker').length
  const owners = [...new Set(snapshot.windows.map((w) => w.owner))]
  const [error, note] = useState('')
  const headless = snapshot.packages.filter((b) => b.manifest.service)
  snapshot.background.forEach((bg) => {
    if (!headless.some((b) => b.manifest.id === bg.app))
      headless.push({
        manifest: {
          id: bg.app,
          title: bg.title,
          service: { name: bg.endpoint.slice(8) },
          requires: bg.requires,
        },
      })
  })
  const count = owners.length + snapshot.background.length
  async function control(method, data, title) {
    if (
      title &&
      !(
        await ctx.call('dialogs', 'confirm', {
          message: method + ' ' + title + '? Unsaved changes may be lost.',
        })
      ).confirmed
    )
      return
    try {
      await ctx.call('process', method, data)
      note('')
      refresh()
    } catch (e) {
      note(String(e))
    }
  }
  return (
    <div className="process-table">
      <div className="bar">
        <strong>
          {count} {count === 1 ? 'process' : 'processes'}
        </strong>
        <i />
        <small>
          {workers} model {workers === 1 ? 'worker' : 'workers'} ·{' '}
          {snapshot.windows.length}{' '}
          {snapshot.windows.length === 1 ? 'window' : 'windows'}
        </small>
      </div>
      {error && <p>{error}</p>}
      <table>
        <thead>
          <tr>
            {['PID', 'Application', 'Realm', 'Resources', 'Grants', ''].map(
              (k) => (
                <th key={k}>{k}</th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {headless.map(({ manifest: m }) => {
            const bg = snapshot.background.find((b) => b.app === m.id)
            return (
              <tr key={m.id}>
                <td>{bg ? '#' + bg.owner : '—'}</td>
                <td>
                  <strong>{m.title}</strong>
                  <br />
                  <small>service:{m.service.name}</small>
                </td>
                <td>{bg.engine} · service</td>
                <td>
                  {bg
                    ? bg.pending + ' pending · ' + bg.calls + ' calls'
                    : 'Stopped'}
                </td>
                <td>{m.requires.map((r) => r.name).join(', ')}</td>
                <td>
                  {bg ? (
                    <>
                      <button onClick={() => explore({ owner: bg.owner })}>
                        Explore ↗
                      </button>
                      <button
                        onClick={() => control('restart', { owner: bg.owner })}
                      >
                        Restart
                      </button>
                      <button
                        onClick={() => control('stop', { owner: bg.owner })}
                      >
                        Stop
                      </button>
                    </>
                  ) : (
                    <button onClick={() => control('start', { id: m.id })}>
                      Start
                    </button>
                  )}
                </td>
              </tr>
            )
          })}
          {owners.map((id) => {
            const rows = snapshot.windows.filter((w) => w.owner === id)
            const grants = snapshot.grants.filter(
              (g) => g.valid && g.owner === id,
            )
            const voice = snapshot.instruments.find((v) => v.owner === id)
            return (
              <tr key={id}>
                <td>#{id}</td>
                <td>
                  <strong>{rows.map((w) => w.title).join(' · ')}</strong>
                  <br />
                  <small>
                    {rows
                      .map(
                        (w) =>
                          'window ' +
                          w.id +
                          (w.revision ? ' / r' + w.revision : ''),
                      )
                      .join(', ')}
                  </small>
                </td>
                <td>{rows[0].engine || rows[0].realm}</td>
                <td>
                  {voice?.live ? '● Playing · ' : ''}
                  {rows[0].subscriptions}{' '}
                  {rows[0].subscriptions === 1 ? 'stream' : 'streams'}
                </td>
                <td>{grants.map((g) => g.to).join(', ') || '—'}</td>
                <td>
                  {ctx.owner === id ? (
                    <small>SELF</small>
                  ) : (
                    <>
                      {rows
                        .filter((w) => w.renderer === 'ctk-js/1')
                        .map((w) => (
                          <button
                            key={w.id}
                            onClick={() =>
                              explore({ owner: id, windowId: w.id })
                            }
                          >
                            {rows.length > 1 ? w.title + ' ' : ''}Explore ↗
                          </button>
                        ))}
                      <button
                        aria-label={'Restart ' + rows[0].title}
                        onClick={() =>
                          control('restart', { owner: id }, rows[0].title)
                        }
                      >
                        Restart
                      </button>
                      <button
                        aria-label={'Terminate ' + rows[0].title}
                        onClick={() =>
                          control('stop', { owner: id }, rows[0].title)
                        }
                      >
                        Terminate
                      </button>
                    </>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p>
        Termination closes every window owned by the process and releases its
        grants. Host tools share the desktop thread.
      </p>
    </div>
  )
}
function Programs({ ctx, snapshot, initial }) {
  const [sources, setSources] = useState({}),
    [target, pick] = useState(initial?.id ?? 'local.studio'),
    [index, select] = useState(initial?.program ?? 'source')
  useEffect(() => {
    ctx.call('telemetry', 'sources').then(setSources).catch(console.error)
  }, [])
  const pkg = snapshot.packages.find((b) => b.manifest.id === target)
  const program = pkg?.programs.find((p) => p.name === index)
  const files = Object.assign(
    {},
    ...(pkg?.programs ?? []).map((p) => p.wire.files ?? {}),
  )
  const source = index.startsWith('file:')
    ? files[index.slice(5)]
    : pkg
      ? pkg.source
      : sources[target]
  return (
    <div className="programs fill">
      <div className="program-list">
        <small>APPLICATIONS</small>
        {snapshot.packages.map((b) => (
          <button
            key={b.manifest.id}
            className={target === b.manifest.id ? 'primary' : ''}
            onClick={() => {
              pick(b.manifest.id)
              select('source')
            }}
          >
            {b.manifest.title}
          </button>
        ))}
        <small>HOST SOURCE</small>
        {Object.keys(sources)
          .sort()
          .map((k) => (
            <button
              key={k}
              className={target === k ? 'primary' : ''}
              onClick={() => {
                pick(k)
                select('source')
              }}
            >
              {k}
            </button>
          ))}
      </div>
      <div className="page">
        <div className="bar">
          {pkg ? (
            <>
              <select
                aria-label="Program"
                value={index}
                onChange={(e) => select(e.target.value)}
              >
                <option value="source">JavaScript builder</option>
                {Object.keys(files).map((file) => (
                  <option key={file} value={'file:' + file}>
                    {file}
                  </option>
                ))}
                <option value="bundle">Package IR</option>
                {pkg.programs.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.dialect} · {p.name}
                  </option>
                ))}
              </select>
              <i />
              {pkg.source && (
                <button
                  onClick={() =>
                    ctx.call('launcher', 'tool', {
                      title: 'App Studio',
                      input: {
                        bundle: pkg,
                        title: pkg.manifest.title,
                      },
                    })
                  }
                >
                  Edit copy
                </button>
              )}
            </>
          ) : (
            <strong>{target}</strong>
          )}
        </div>
        {index === 'source' || index.startsWith('file:') ? (
          <Code
            value={
              source ??
              (pkg
                ? 'Source was not included with this package. Select Package IR.'
                : 'Loading…')
            }
            js
          />
        ) : program ? (
          <Code key={program.name} value={program} />
        ) : (
          <PackageData bundle={pkg} />
        )}
        <output>
          {program
            ? program.dialect +
              ' · ' +
              program.name +
              ' · ' +
              JSON.stringify(program.wire).length +
              ' wire characters'
            : pkg
              ? pkg.manifest.id + ' · ' + pkg.programs.length + ' programs'
              : 'Bundled TypeScript / read only'}
        </output>
      </div>
    </div>
  )
}
function MountedProgram({ ctx, windowId, captured }) {
  const [result, set] = useState()
  useEffect(() => {
    if (!captured && !windowId) return
    let live = true
    const read = captured
      ? ctx.call('telemetry', 'mounted', { request: captured })
      : ctx.call('ui', 'inspect', { id: windowId })
    read.then(
      ({ view, version }) => {
        if (live) set({ view, version })
      },
      (e) => {
        if (live) set({ error: String(e) })
      },
    )
    return () => {
      live = false
    }
  }, [windowId, captured, ctx])
  const program = result
  if (!program?.view)
    return <p>{program?.error ?? 'Reading mounted program…'}</p>
  return (
    <Code
      value={{
        origin: captured ? 'Captured at mount' : 'Live ui.inspect',
        version: program.version,
        name: program.view.name,
        dialect: program.view.dialect,
        wire: program.view.wire,
      }}
    />
  )
}
function Requests({ ctx, snapshot, go, request, explore }) {
  const [id, choose] = useState(request),
    [tab, select] = useState('Input'),
    [search, find] = useState(''),
    [root, filter] = useState()
  const groups = new Map()
  snapshot.events.forEach((row) => {
    if (root !== void 0 && row.root !== root) return
    if (
      ![
        row.from,
        row.to + '.' + row.method,
        row.ownerLabel,
        'PID ' + row.owner,
        '#' + row.request,
      ]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase())
    )
      return
    groups.set(row.request, row)
  })
  const rows = [...groups.values()].reverse()
  const current = groups.get(id ?? -1) ?? rows[0]
  const items = snapshot.messages
  const item = items.find((x) => x.request === current?.request),
    prev = items.find((x) => x.request === item?.previous)
  const phases = snapshot.events.filter((x) => x.request === current?.request)
  const pkg = snapshot.packages.find(
    (b) => b.manifest.id === current?.ownerLabel,
  )
  const parentId = current?.parentRequest
  const parent = parentId && snapshot.events.find((r) => r.request === parentId)
  const mount =
    item?.mount ??
    (current?.to === 'ui' && current.method === 'mount'
      ? snapshot.windows.find((w) => w.mountRequest === current.request)
      : void 0)
  const origin = [...snapshot.windows, ...snapshot.background].find(
    (w) =>
      w.owner === (mount?.owner ?? current?.owner) &&
      (w.renderer === 'ctk-js/1' || w.endpoint) &&
      w.owner !== ctx.owner,
  )
  function jump(request) {
    find('')
    choose(request)
    select('Input')
  }
  const stats = summarize(
    snapshot.events.filter((r) => root === void 0 || r.root === root),
  )
  const args = item?.input
  const programs = new Map()
  for (const [name, value] of Object.entries(args ?? {}))
    if (isProgram(value)) programs.set('field:' + name, name)
  const field = programs.get(tab)
  const payload = (input) => {
    if (current?.to === 'compiler' && typeof input?.wire === 'string') {
      try {
        return { ...input, wire: JSON.parse(input.wire) }
      } catch {}
    }
    return input
  }
  return (
    <div className="page">
      <div className="bar">
        <input
          aria-label="Filter requests"
          placeholder="Filter requests"
          title="Search sender, service, PID, request number or method"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        <small>
          {stats.calls} replies · {stats.failed} denied
        </small>
        <i />
        <button
          disabled={!current && root === void 0}
          onClick={() => filter(root === void 0 ? current?.root : void 0)}
        >
          {root === void 0 ? 'Trace root' : 'Clear root ' + root}
        </button>
      </div>
      <div className="exchange fill">
        <div className="fill">
          {rows.map((r) => (
            <button
              className={current === r ? 'request selected' : 'request'}
              key={r.request}
              onClick={() => {
                choose(r.request)
                select('Input')
              }}
            >
              <small>
                #{r.request} · PID {r.owner}
              </small>
              <small className={r.phase === 'denied' ? 'denied' : ''}>
                {r.phase}
              </small>
              <span className="request-path">
                <span>{r.from}</span>
                {' → '}
                <strong>
                  {r.to}.{r.method}
                </strong>
              </span>
            </button>
          ))}
          {!rows.length && (
            <p>
              No matching calls. Open Synth Studio and press Play or compile a
              filter in IR Studio.
            </p>
          )}
        </div>
        <div className="page">
          {current && (
            <>
              <div className="request-route">
                <div>
                  <small>From</small>
                  <strong>{current.from}</strong>
                </div>
                <span aria-hidden="true">→</span>
                <div>
                  <small>To</small>
                  <strong>
                    {current.to}.{current.method}
                  </strong>
                </div>
                <small>
                  #{current.request} · Root {current.root}
                  {item?.elapsed != null
                    ? ' · ' + item.elapsed.toFixed(2) + ' ms'
                    : ''}
                </small>
                <small>
                  Owner · {current.ownerLabel} · PID {current.owner}
                </small>
                {parent && (
                  <button onClick={() => jump(parentId)}>
                    ↑ Parent #{parentId} · {parent.to}.{parent.method}
                  </button>
                )}
                {parentId && !parent && (
                  <small>Parent #{parentId} expired</small>
                )}
              </div>
              <div className="bar">
                {phases.map((r, i) => (
                  <small key={r.seq}>
                    {i > 0 ? '→ ' : ''}#{r.seq} {r.phase}
                  </small>
                ))}
                <i />
                {origin && (
                  <button
                    onClick={() =>
                      explore({
                        owner: origin.owner,
                        windowId: origin.id,
                        request: current.request,
                      })
                    }
                  >
                    Explore ↗
                  </button>
                )}
                {pkg && (
                  <button
                    onClick={() =>
                      go({
                        id: pkg.manifest.id,
                        program: item?.handler || 'source',
                      })
                    }
                  >
                    {item?.handler || 'Source'} ↗
                  </button>
                )}
              </div>
              {mount && (
                <div className="bar mount-path">
                  <small>
                    Window #{mount.id} · PID {mount.owner} → {mount.app} →{' '}
                    {mount.program}
                  </small>
                  <i />
                  <button
                    className={tab === 'View IR' ? 'primary' : ''}
                    onClick={() => {
                      choose(current.request)
                      select(tab === 'View IR' ? 'Input' : 'View IR')
                    }}
                  >
                    {tab === 'View IR' ? 'Back to request' : 'View IR'}
                  </button>
                </div>
              )}
              {mount && tab === 'View IR' ? (
                <MountedProgram
                  key={current.request}
                  ctx={ctx}
                  windowId={mount.id}
                  captured={item?.mount?.request}
                />
              ) : !item ? (
                <div className="paper">
                  <h3>Metadata only</h3>Enable capture and repeat the action.
                  Requests already completed have no recorded payload.
                </div>
              ) : (
                <>
                  <div className="bar">
                    {['Input', 'Reply', 'Changes', ...programs.keys()].map(
                      (k) => {
                        const name = programs.get(k) ?? k
                        return (
                          <button
                            key={k}
                            className={k === tab ? 'primary' : ''}
                            onClick={() => select(k)}
                          >
                            {name.charAt(0).toUpperCase() + name.slice(1)}
                          </button>
                        )
                      },
                    )}
                    <i />
                    {current.to === 'compiler' && args?.wire && (
                      <button
                        onClick={() =>
                          ctx.call('launcher', 'tool', {
                            title: 'IR Studio',
                            input: { wire: args.wire },
                          })
                        }
                      >
                        Inspect Pulse ↗
                      </button>
                    )}
                    {prev && (
                      <button
                        onClick={() => {
                          filter(void 0)
                          jump(prev.request)
                        }}
                      >
                        ← #{prev.request}
                      </button>
                    )}
                  </div>
                  {tab === 'Changes' ? (
                    prev ? (
                      <Code
                        value={{
                          previous: prev.request,
                          request: item.request,
                          input: changes(payload(prev.input), payload(args)),
                          reply: changes(prev.reply, item.reply),
                        }}
                      />
                    ) : (
                      <p>
                        Send the same method twice from this window to compare
                        requests.
                      </p>
                    )
                  ) : (
                    <Code
                      key={current.request + '-' + tab}
                      value={
                        tab === 'Reply'
                          ? item.reply
                          : field !== void 0
                            ? args[field]
                            : payload(args)
                      }
                    />
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
export default function Inspector({ os: ctx, input }) {
  const [request, focus] = useState(input?.request)
  const [selection, explore] = useState(null)
  const [session, save] = useState(null)
  function trace(id) {
    focus(id)
    select('Requests')
  }
  const [tab, select] = useState(
      input?.component ? 'Live UI' : input?.title ? 'Programs' : 'Requests',
    ),
    [initial, route] = useState(input?.title ? { id: input.id } : void 0)
  const [snapshot, set] = useState(),
    [paused, pause] = useState(false)
  const latest = useRef(null)
  const refresh = () => set(latest.current)
  useEffect(() => {
    if (!paused && !selection)
      return ctx.watch('telemetry', 'watch', (v) => {
        latest.current = v
        set(v)
      })
  }, [paused, selection])
  if (selection)
    return (
      <Explorer
        os={ctx}
        owner={selection.owner}
        initial={selection}
        onClose={() => explore(null)}
        onRequest={(id) => {
          explore(null)
          trace(id)
        }}
      />
    )
  if (!snapshot) return <p>Connecting to telemetry…</p>
  const command = (method) =>
    ctx
      .call('telemetry', method, {})
      .then((r) =>
        set((s) => ({
          ...s,
          ...r,
          ...(method === 'clear' ? { messages: [] } : {}),
        })),
      )
      .catch(console.error)
  return (
    <div className="page">
      <div className="bar">
        {[
          'Requests',
          'Processes',
          'Performance',
          'Live UI',
          'Debug',
          'Programs',
          'Permissions',
          'Audio',
        ].map((k) => (
          <button
            key={k}
            onClick={() => {
              focus(undefined)
              select(k)
              if (k === 'Debug') pause(false)
            }}
            className={tab === k ? 'primary' : ''}
          >
            {k}
          </button>
        ))}
        <i />
        <button disabled={tab === 'Debug'} onClick={() => pause(!paused)}>
          {paused ? 'Resume' : 'Pause'}
        </button>
        <button
          onClick={() => {
            command('clear')
          }}
        >
          Clear bodies
        </button>
        <button
          className={snapshot.enabled ? 'recording' : ''}
          onClick={() => {
            command('toggle')
          }}
        >
          {snapshot.enabled ? '● Stop capture' : 'Capture bodies'}
        </button>
      </div>
      <div className="fill monitor">
        {tab === 'Debug' ? (
          <Debug
            explore={explore}
            ctx={ctx}
            session={session}
            save={save}
            trace={trace}
            snapshot={snapshot}
          />
        ) : tab === 'Performance' ? (
          <Performance
            snapshot={snapshot}
            explore={explore}
            trace={trace}
            paused={paused}
          />
        ) : tab === 'Processes' ? (
          <Processes
            explore={explore}
            snapshot={snapshot}
            ctx={ctx}
            refresh={refresh}
          />
        ) : tab === 'Live UI' ? (
          <Live
            explore={explore}
            trace={trace}
            input={input}
            ctx={ctx}
            windows={snapshot.windows}
          />
        ) : tab === 'Requests' ? (
          <Requests
            explore={explore}
            request={request}
            ctx={ctx}
            snapshot={snapshot}
            go={(r) => {
              route(r)
              select('Programs')
            }}
          />
        ) : tab === 'Programs' ? (
          <Programs ctx={ctx} snapshot={snapshot} initial={initial} />
        ) : tab === 'Permissions' ? (
          snapshot.grants.map((g) => (
            <div className="bar" key={g.id}>
              <b>
                {g.from} → {g.to}
              </b>
              <small>{g.methods.join(' · ')}</small>
              <i />
              <button
                disabled={!g.valid}
                onClick={() => {
                  ctx
                    .call('process', 'revoke', { id: g.id })
                    .then(refresh)
                    .catch(console.error)
                }}
              >
                {g.valid ? 'Revoke' : 'Revoked'}
              </button>
            </div>
          ))
        ) : (
          <Code value={snapshot.instruments} />
        )}
      </div>
      <output>
        {snapshot.enabled
          ? 'Recording local request bodies including text · stop when done'
          : 'Capture off'}{' '}
        · {snapshot.messages.length} in memory · {snapshot.events.length} events
      </output>
    </div>
  )
}
