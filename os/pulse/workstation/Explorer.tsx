import React, {
  useLayoutEffect,
  useRef,
  useState,
  useEffect,
  useMemo,
} from 'react'
import { createPortal } from 'react-dom'
import { track, type IRSnapshot } from '@go-go-golems/ctk-workbench'
import {
  Dock,
  R,
  C,
  T,
  cfgSvg,
  highlight,
} from '@go-go-golems/ctk-workbench/page'
import { CompilerPasses, WasmBody, type Artifact } from './Compiled'
import type { TraceDetail } from './trace'
import type { profileSession } from './profiling'
import type { ActivationEvent } from './ReactSession'

type Result = TraceDetail & {
  compiler?: Artifact
  app: string
  id: string
  program: string
  programs: string[]
  comparison?: number
  profile?: ReturnType<ReturnType<typeof profileSession>['read']>
  activity?: ActivationEvent[]
}
type Point = {
  windowId?: number
  fn?: string
  offset?: number
  line?: number
  file?: string
  site?: number
  program?: string
  request?: number
}
const titles = [
  'Source',
  'Bytecode',
  'ign IR',
  'Graph',
  'Value',
  'Passes',
  'Wasm',
  'Changes',
  'Runtime',
]
// CTK Dock owns document listeners. One physical dock moves between tools.
// Each React mount supplies fresh portal targets, never the previous program's DOM.
let dock: Dock | undefined
let dismiss: (() => void) | undefined
function mountDock(
  el: HTMLDivElement,
  slots: Record<string, HTMLDivElement>,
  close: () => void,
) {
  dismiss?.()
  dismiss = close
  const views = Object.fromEntries(
    titles.map((title) => [
      title,
      { title, render: (body) => body.replaceChildren(slots[title]) },
    ]),
  )
  if (!dock) {
    const root = document.createElement('div')
    root.className = 'dock'
    dock = new Dock({
      root,
      views,
      key: 'patchos.explorer.compiler',
      initial: 'inspect',
      layouts: {
        inspect: {
          title: 'Inspect',
          about: 'Source, code and control flow',
          make: () =>
            R([
              C([T(['Source']), T(['Bytecode'])]),
              C([
                T(['ign IR', 'Passes', 'Changes']),
                T(['Graph', 'Value', 'Runtime', 'Wasm']),
              ]),
            ]),
        },
        compiler: {
          title: 'Compiler',
          about: 'Inspect actual lowering and WebAssembly',
          make: () =>
            R([
              C([T(['Source', 'Bytecode']), T(['ign IR', 'Graph', 'Value'])]),
              C([T(['Passes', 'Changes', 'Runtime']), T(['Wasm'])]),
            ]),
        },
        execute: {
          title: 'Execution',
          about: 'Profile and trace a callback',
          make: () =>
            R([
              T(['Runtime', 'Graph', 'Passes', 'Changes', 'Wasm']),
              C([T(['ign IR', 'Bytecode']), T(['Source', 'Value'])]),
            ]),
        },
      },
    })
  }
  dock.o.views = views
  el.append(dock.o.root)
  dock.build()
  return () => {
    if (dismiss !== close) return
    dismiss = undefined
    dock!.o.root.remove()
    dock!.o.views = {}
    dock!.o.root.replaceChildren()
    dock!.tiles.clear()
    dock!.root = null
    dock!.maxed = null
  }
}

function Mark({ text, lang = 'ir' }: { text: string; lang?: 'js' | 'ir' }) {
  return <span dangerouslySetInnerHTML={{ __html: highlight(text, lang) }} />
}
function Graph({
  snap,
  line,
  choose,
}: {
  snap: IRSnapshot
  line: number
  choose: (n: number) => void
}) {
  const image = useMemo(() => cfgSvg(snap, line), [snap, line])
  return (
    <div
      className="cx-graph"
      onClick={(event) => {
        const node = (event.target as Element).closest('[data-line],.node')
        if (!node) return
        if (node.hasAttribute('data-line'))
          choose(Number(node.getAttribute('data-line')))
        else {
          const nodes = event.currentTarget.querySelectorAll('.node')
          const index = Array.from(nodes).indexOf(node)
          if (index >= 0) choose(snap.blocks[index].line + 1)
        }
      }}
      dangerouslySetInnerHTML={{ __html: image }}
    />
  )
}

export function Explorer({
  os,
  service,
  build,
  owner,
  initial,
  onClose,
  onRequest,
}: {
  os: any
  service?: string
  build?: number
  owner?: number
  initial?: Point
  onClose: () => void
  onRequest?: (request: number) => void
}) {
  const [data, set] = useState<Result>()
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [line, choose] = useState(0)
  const [point, focus] = useState<Point>({})
  const [revision, compare] = useState(false)
  const [stage, show] = useState(0)
  const compilerMode = useRef(false)
  const [integer, useInteger] = useState(true)
  const [refresh, redraw] = useState(0)
  const host = useRef<HTMLDivElement>(null)
  const recording = useRef(false)
  const turn = useRef(0)
  const slots = useMemo(
    () =>
      Object.fromEntries(
        titles.map((k) => {
          const el = document.createElement('div')
          el.className = 'cx-pane'
          el.dataset.pane = k
          return [k, el]
        }),
      ),
    [],
  )
  const call = (method: string, args: object) =>
    service
      ? os.call(service, 'trace', args)
      : os.call('trace', method, { ...args, windowId: initial?.windowId })
  useLayoutEffect(() => mountDock(host.current!, slots, onClose), [])
  useEffect(() => {
    read(initial ?? {})
    return () => {
      turn.current++
      if (recording.current)
        call('profile', { owner, start: false }).catch(() => {})
    }
  }, [owner, build])
  useLayoutEffect(() => {
    const scroll = () => {
      for (const el of Object.values(slots)) {
        if (!el.isConnected) continue
        const graph = el.querySelector('.node.sel')
        if (graph) {
          const box = graph.getBoundingClientRect(),
            pane = el.getBoundingClientRect()
          if (box.bottom > pane.bottom || box.top < pane.top)
            el.scrollTop += box.top - pane.top - (pane.height - box.height) / 2
          if (box.right > pane.right || box.left < pane.left)
            el.scrollLeft += box.left - pane.left - (pane.width - box.width) / 2
        }
        const hit = el.querySelector<HTMLElement>('.cx-selected')
        if (
          hit &&
          (hit.offsetTop <
            el.scrollTop +
              (el.querySelector<HTMLElement>('.cx-strip')?.offsetHeight ?? 0) ||
            hit.offsetTop + hit.offsetHeight > el.scrollTop + el.clientHeight)
        )
          el.scrollTop = Math.max(0, hit.offsetTop - el.clientHeight / 2)
      }
    }
    scroll()
    const observer = new ResizeObserver(scroll)
    for (const el of Object.values(slots)) observer.observe(el)
    return () => observer.disconnect()
  }, [line, point, data, stage, refresh, integer])
  async function read(next: Point, start?: boolean) {
    const id = ++turn.current
    wait(true)
    fail('')
    try {
      if (start !== undefined) {
        recording.current = start
        await call('profile', { owner, start })
        if (id !== turn.current) return
      }
      const target = owner !== undefined ? { owner } : { build }
      const r: Result = await call(owner !== undefined ? 'live' : 'built', {
        ...next,
        ...target,
        compiler: compilerMode.current,
      })
      if (id !== turn.current) return
      if (next.request !== undefined) {
        const event =
          r.profile?.events.find((e) => e.request === next.request) ??
          r.activity?.find((e) => e.request === next.request)
        if (
          event &&
          event.fn !== r.fn &&
          !next.fn &&
          r.functions.some((f) => f.name === event.fn)
        ) {
          return read({ ...next, fn: event.fn })
        }
        if (event && 'site' in event) next = { ...next, site: event.site }
        else if (event && 'offset' in event)
          next = { ...next, offset: event.offset }
      }
      set(r)
      show(0)
      if (!r.revision) compare(false)
      const offset =
        next.offset ??
        (next.line &&
          r.code.find(
            (c) => c.origin?.line === next.line && c.offset !== undefined,
          )?.offset)
      const site =
        r.sites.find((s) =>
          next.site !== undefined
            ? s.index === next.site
            : offset !== undefined && s.offset === offset,
        ) ??
        (offset === undefined &&
        next.line === undefined &&
        next.request === undefined
          ? (r.sites.find((s) => s.offset !== undefined) ?? r.sites[0])
          : undefined)
      choose(site?.line ?? 0)
      focus({
        offset: next.site === undefined ? offset : undefined,
        line: next.line,
        request: next.request,
      })
      if (start !== undefined || next.request !== undefined)
        dock?.open('Runtime')
    } catch (e) {
      if (id === turn.current) fail(String(e))
    } finally {
      if (id === turn.current) wait(false)
    }
  }
  const open = (tab: string) => {
    dock?.open(tab)
    redraw((n) => n + 1)
  }
  function layout(mode: string) {
    compilerMode.current = mode === 'compiler'
    dock?.applyLayout(mode)
    if (compilerMode.current && data && !data.compiler)
      read({
        fn: data.fn,
        program: data.program,
        site: data.sites.find((s) => s.line === line)?.index,
      })
    redraw((n) => n + 1)
  }
  const header = (
    <div className="bar cx-head">
      <button onClick={onClose}>← Back</button>
      <b>Compiler Explorer</b>
      <small title={data?.app}>{data?.id}</small>
      {data && (
        <>
          {data.programs.length > 1 && (
            <select
              aria-label="Trace program"
              value={data.program}
              onChange={(e) => read({ program: e.target.value })}
            >
              {data.programs.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          )}
          <select
            aria-label="Trace function"
            value={data.fn}
            onChange={(e) =>
              read({ program: data.program, fn: e.target.value })
            }
          >
            {data.functions.map((f) => (
              <option key={f.name} value={f.name}>
                {f.name}
                {f.line ? ' · L' + f.line : ''}
              </option>
            ))}
          </select>
          <i />
          {owner !== undefined && (
            <>
              <button
                disabled={busy}
                className={data.profile?.active ? 'recording' : ''}
                onClick={() => read({ fn: data.fn }, !data.profile?.active)}
              >
                {data.profile?.active ? '■ Stop' : '● Record'}
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  read({
                    fn: data.fn,
                    site: data.sites.find((s) => s.line === line)?.index,
                  })
                }
              >
                Refresh
              </button>
            </>
          )}
          <button onClick={() => layout('inspect')}>Inspect</button>
          <button disabled={busy} onClick={() => layout('compiler')}>
            Compiler
          </button>
          <button onClick={() => layout('execute')}>Execution</button>
        </>
      )}
    </div>
  )
  let panels: Record<string, React.ReactNode> = {}
  let status = ''
  if (data) {
    const { steps, sites, code, profile, activity } = data
    const snap = steps[0].snap
    const selected = snap.lines[line]
    const anchor = sites.find((s) => s.line === line)
    const offset = point.offset ?? anchor?.offset
    const byte = code.find((c) => c.offset === offset && offset !== undefined)
    const declared = data.functions.find((f) => f.name === data.fn)?.line
    const unmapped =
      line === 0 &&
      (offset !== undefined ||
        point.line !== undefined ||
        point.request !== undefined)
    const sourceLine =
      point.line ?? byte?.origin?.line ?? (unmapped ? undefined : declared)
    const path = track(
      steps.map((s, i) => ({ step: i, snap: s.snap })),
      0,
      line,
    )
    const value = selected?.lineage
    const related = new Set([...(value?.args ?? []), ...(value?.uses ?? [])])
    const navigate = (n: number) => {
      choose(n)
      focus({})
    }
    const selectByte = (off: number, at?: number) => {
      const dest = sites.find((s) => s.offset === off)
      choose(dest?.line ?? 0)
      focus({ offset: off, line: at })
      show(0)
    }
    function sourceAt(at: number) {
      const { functions, file, program } = data!
      // On a declaration line the enclosing function may also emit CreateClosure.
      // Go into a named body first. Its bytecode still links back to the line.
      const declaration = functions.find(
        (f) => f.file === file && f.line === at,
      )
      if (declaration && declaration.name !== data!.fn)
        return read({ fn: declaration.name, program, line: at })
      const item = code.find(
        (c) =>
          c.origin?.line === at &&
          c.offset !== undefined &&
          sites.some((s) => s.offset === c.offset),
      )
      if (item?.offset !== undefined) selectByte(item.offset, at)
      else read({ line: at, file, program, fn: declaration?.name })
    }
    const lineClass = (active: boolean) =>
      'cx-row' + (active ? ' cx-selected' : '')
    const jump = (fn: string) => read({ fn, program: data.program })
    const hits = new Map(sites.map((s) => [s.line, profile?.sites?.[s.index]]))
    const count = profile?.sites?.length
    const diff = revision && data.revision ? data.revision : data.pass
    const prior = revision && data.before ? data.before : snap
    const after = revision && data.before ? snap : steps.at(-1)!.snap
    const refs = (label: string, items?: string[]) => (
      <div className="cx-links">
        <small>{label}</small>
        {items?.length
          ? items.map((ref, i) => {
              const n = snap.lines.findIndex((l) => l.ref === ref)
              return (
                <button
                  key={i}
                  title={n < 0 ? 'Function parameter' : snap.lines[n].text}
                  onClick={() => navigate(Math.max(0, n))}
                >
                  {ref}
                </button>
              )
            })
          : '—'}
      </div>
    )
    const artifact = data.compiler
    const body = (integer && artifact?.variants[1]) || artifact?.variants[0]
    const compiled =
      artifact && body
        ? {
            body,
            artifact,
            offset,
            line,
            select: (row: { ignLine?: number; offset?: number }) => {
              if (row.ignLine !== undefined) {
                navigate(row.ignLine)
                show(0)
              } else if (row.offset !== undefined) selectByte(row.offset)
            },
          }
        : undefined
    const prompt = (
      <div className="cx-details">
        <button
          className="primary"
          disabled={busy}
          onClick={() => layout('compiler')}
        >
          {busy ? 'Compiling…' : 'Show compiler passes and Wasm'}
        </button>
        <p>
          Inspect the selected function through lowering, optimization and
          emission. Open Changes for counter insertion and build comparisons.
        </p>
      </div>
    )
    const pass = steps[stage] ?? steps[0]
    const inputLines = new Map(data.pass.rows.map((row) => [row.b, row.a]))
    // Each probe immediately precedes its original instruction in the transformed snapshot.
    for (const s of sites) inputLines.set(s.line + s.index, s.line)
    status = [
      data.app,
      data.program,
      data.file,
      sourceLine
        ? 'L' +
          sourceLine +
          (!point.line && !byte?.origin ? ' (declaration)' : '')
        : '',
      offset !== undefined ? '@' + offset : '',
      unmapped ? 'No corresponding ign instruction' : selected?.ref,
      byte?.binding,
      profile?.active ? 'Recording · refresh for counts' : '',
    ]
      .filter(Boolean)
      .join('  ·  ')
    panels = {
      Source: (
        <>
          {data.source.split('\n').map((text, i) => (
            <button
              key={i}
              onClick={() => sourceAt(i + 1)}
              className={lineClass(i + 1 === sourceLine)}
            >
              <small>{i + 1}</small>
              <Mark lang="js" text={text || ' '} />
            </button>
          ))}
        </>
      ),
      Bytecode: (
        <>
          {code.map((row, i) => (
            <div
              key={i}
              className={'cx-byte' + (row === byte ? ' cx-selected' : '')}
            >
              <button
                className="cx-row"
                disabled={row.offset === undefined}
                onClick={() => selectByte(row.offset!)}
              >
                {row.offset !== undefined && <small>{row.offset}</small>}
                <Mark text={row.text} />
                {row.binding && <strong>{row.binding}</strong>}
              </button>
              {row.closure && (
                <button className="cx-link" onClick={() => jump(row.closure!)}>
                  ↗ {row.closure}
                </button>
              )}
            </div>
          ))}
        </>
      ),
      'ign IR': (
        <>
          <div className="cx-strip">
            {steps.map((s, i) => (
              <button
                aria-pressed={stage === i}
                onClick={() => show(i)}
                key={i}
              >
                {s.name}
              </button>
            ))}
            <i />
            <button onClick={() => open('Value')}>Why?</button>
          </div>
          {pass.snap.lines.map((l, i) => {
            const inputLine = stage ? inputLines.get(i) : i
            const n = inputLine === undefined ? undefined : hits.get(inputLine)
            return (
              <button
                key={i}
                className={
                  lineClass(!unmapped && path[stage]?.line === i) +
                  (l.ref && related.has(l.ref) ? ' cx-related' : '')
                }
                onClick={() => {
                  if (inputLine !== undefined) navigate(inputLine)
                }}
              >
                <small className={n ? 'cx-hot' : ''}>
                  {count && n !== undefined ? n + '×' : i + 1}
                </small>
                <Mark text={l.text} />
              </button>
            )
          })}
        </>
      ),
      Graph: <Graph snap={snap} line={line} choose={navigate} />,
      Value: (
        <div className="cx-details">
          <code>
            {unmapped
              ? 'No corresponding ign instruction'
              : selected?.text.trim()}
          </code>
          {selected?.help && <p>{selected.help}</p>}
          {byte && (
            <button className="cx-link" onClick={() => open('Bytecode')}>
              {byte.text} {byte.binding}
            </button>
          )}
          {byte?.closure && (
            <button onClick={() => jump(byte.closure!)}>
              Open {byte.closure} ↗
            </button>
          )}
          {refs('Inputs', value?.args)}
          {refs('Used by', value?.uses)}
          {path.map((p, i) => (
            <div key={i} className="cx-links">
              <small>{steps[i].name}</small>
              {p.did}
              {p.line !== undefined ? ' · row ' + (p.line + 1) : ''}
            </div>
          ))}
          {value?.history.map((v, i) => <small key={i}>{v}</small>)}
          {value?.rows.map((r, i) => (
            <div key={i}>
              <small>
                {r.ir} · {r.how}
              </small>
              <code>{r.text}</code>
            </div>
          ))}
        </div>
      ),
      Passes: compiled ? (
        <CompilerPasses key={compiled.body.name} {...compiled} />
      ) : (
        prompt
      ),
      Wasm: compiled ? <WasmBody {...compiled} choose={useInteger} /> : prompt,
      Changes: (
        <>
          <div className="cx-strip">
            <button aria-pressed={!revision} onClick={() => compare(false)}>
              Insert counters
            </button>
            {data.before && (
              <button aria-pressed={revision} onClick={() => compare(true)}>
                vs build {data.comparison}
              </button>
            )}
            <small>
              {diff.recorded ? 'identity' : 'text'} · +{diff.counts.added} −
              {diff.counts.removed} Δ{diff.counts.changed}
            </small>
          </div>
          {!revision && (
            <small className="cx-note">
              JS → bytecode → ign → Mid → Wasm. Recording maps executed sites to
              ign and uses the general Wasm export.
            </small>
          )}
          {!revision &&
            data.stages.map((s, i) => (
              <small className="cx-note" key={i}>
                {s.name} · {s.ms.toFixed(2)} ms · inspection
              </small>
            ))}
          {diff.rows.map((row, i) => (
            <button
              key={i}
              disabled={revision ? row.b === undefined : row.a === undefined}
              className={'cx-row cx-' + row.kind}
              onClick={() => {
                navigate((revision ? row.b : row.a)!)
                show(0)
                open('ign IR')
              }}
            >
              <small>
                {
                  { added: '+', removed: '−', changed: 'Δ', same: ' ' }[
                    row.kind
                  ]
                }
              </small>
              <Mark
                text={
                  row.b === undefined
                    ? prior.lines[row.a!].text
                    : after.lines[row.b].text
                }
              />
            </button>
          ))}
        </>
      ),
      Runtime: profile ? (
        <div className="cx-runtime">
          <div className="cx-strip">
            <b>{profile.active ? 'Recording' : 'Profile'}</b>
            <small>Entries · operations · inclusive ms</small>
          </div>
          {!profile.functions.length && (
            <p>
              {profile.active
                ? 'Interact with the window, then refresh or stop.'
                : 'Record an interaction to see executed instructions.'}
            </p>
          )}
          {profile.functions.map((s) => (
            <button
              key={s.name}
              className={lineClass(s.name === data!.fn)}
              onClick={() => jump(s.name)}
            >
              <b>{s.name}</b>
              <i />
              {s.calls} · {s.work} · {s.ms.toFixed(2)} ms
            </button>
          ))}
          {!!profile.events.length && (
            <small className="cx-note">Recorded activity · oldest first</small>
          )}
          {profile.events.map((e, i) => (
            <div key={i} className="cx-byte">
              <button
                className="cx-row"
                onClick={() => read({ fn: e.fn, site: e.site })}
              >
                <small>{e.ms.toFixed(1)}</small>
                <strong>{e.phase}</strong> {e.fn}
              </button>
              {e.request && (
                <button
                  className="cx-link"
                  onClick={() => onRequest?.(e.request!)}
                >
                  #{e.request} ↗
                </button>
              )}
            </div>
          ))}
          {!!activity?.length && (
            <small className="cx-note">Session · async and service calls</small>
          )}
          {activity
            ?.slice()
            .reverse()
            .map((e) => (
              <div key={e.sequence} className="cx-byte">
                <button
                  className="cx-row"
                  onClick={() => read({ fn: e.fn, offset: e.offset })}
                >
                  <strong>
                    {e.service ? e.service + '.' + e.method : e.phase}
                  </strong>
                  {e.fn}
                  {e.activeMs !== undefined
                    ? ' · ' +
                      e.activeMs.toFixed(1) +
                      ' active / ' +
                      e.waitingMs?.toFixed(1) +
                      ' waiting ms'
                    : ''}
                </button>
                {e.request && (
                  <button
                    className="cx-link"
                    onClick={() => onRequest?.(e.request!)}
                  >
                    #{e.request} ↗
                  </button>
                )}
              </div>
            ))}
        </div>
      ) : (
        <p>Open a running process in System Inspector to record it.</p>
      ),
    }
  }
  return (
    <div className="cx">
      {header}
      {error && <div role="alert">{error}</div>}
      <div ref={host} className="cx-host" />
      {Object.entries(panels).map(([k, node]) =>
        createPortal(node, slots[k], k),
      )}
      <output>
        {busy
          ? compilerMode.current
            ? 'Tracing compiler passes…'
            : 'Reading trace…'
          : status}
      </output>
    </div>
  )
}
