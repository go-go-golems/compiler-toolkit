import { Melody } from './Melody'
import { Source } from './Source'
import { Agent } from '../AgentPanel'
import { patchEnvironment } from './assistant'
import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Dock, R, C, T } from '@go-go-golems/ctk-workbench/page'
import { Editor } from '../Editor'
import { Graph, Listing, Why, linkedRows } from '../Trace'
import { presets } from '../presets'
import { View } from './view'
import { Surface } from './surface'
import { bars } from './frame'
import { services } from './aggregate'
import { defaults, glass, denials } from './applications'

import { createSlice, configureStore } from '@reduxjs/toolkit'
import { useSelector } from 'react-redux'
import { phrase } from '../audio'
const workspace = createSlice({
  name: 'workspace',
  initialState: { kind: 'score', drafts: {} as Record<string, string> },
  reducers: {
    select(s, a) {
      s.kind = a.payload
    },
    edit(s, a) {
      s.drafts[s.kind] = a.payload
    },
    syncScore(s, a) {
      s.drafts.score = a.payload
    },
    clear(s) {
      s.drafts = {}
      s.kind = 'score'
    },
  },
})
export const store = configureStore({ reducer: workspace.reducer })
const { select, edit, clear } = workspace.actions
export const resetDrafts = () => store.dispatch(clear())
const stages = ['Graph', 'Pulse', 'Mid', 'Wasm', 'Why', 'Perf']
const ids = [
  'Patch Studio',
  'IR Studio',
  'Agent',
  'System Inspector',
  'Grants',
  ...stages,
]
const slots = Object.fromEntries(
  ids.map((id) => [id, document.createElement('div')]),
)
export const dock = new Dock({
  root: document.querySelector('main')!,
  key: 'patchos.v1',
  initial: 'studio',
  views: Object.fromEntries(
    ids.map((title) => [
      title,
      {
        title,
        render(el) {
          el.replaceChildren(slots[title])
        },
      },
    ]),
  ),
  layouts: {
    studio: {
      title: 'Studio',
      about: 'Patch and programs',
      make: () =>
        R([
          C(
            [
              T(['Patch Studio'], 0.64),
              T(['System Inspector', 'Grants'], 0.36),
            ],
            0.38,
          ),
          T(['IR Studio', 'Agent'], 0.3),
          T(stages.slice(), 0.32),
        ]),
    },
    trace: {
      title: 'Trace',
      about: 'Inspect compiler passes',
      make: () =>
        R([
          T(['IR Studio', 'Agent', 'Patch Studio']),
          C([T(['Pulse']), T(['Mid', 'Wasm'])]),
          C([T(['Graph', 'Why', 'Perf']), T(['System Inspector', 'Grants'])]),
        ]),
    },
  },
})
dock.build()
export const showSource = (kind: string) => {
  store.dispatch(select(kind))
  dock.open('IR Studio')
}
export function Studio({ rack: r, refresh, title }) {
  const { kind, drafts } = useSelector((s: any) => s)
  const text = drafts[kind] ?? r.programs[kind]
  const [result, show] = useState<any>()
  const [index, focusRow] = useState(-1)
  const [pin, setPin] = useState(null)
  const [fn, setFn] = useState('step')
  const [root, trace] = useState(0)
  const [all, toggle] = useState(false)
  const [metrics, setMetrics] = useState<any>()
  const [installing, install] = useState(false)
  const [busy, setBusy] = useState(false)
  const job = useRef<AbortController | null>(null)
  const [tick, time] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => {
      const p = r.voice.live?.player
      if (p) {
        time(p.ctx.currentTime - p.started)
        p.node?.port.postMessage({ type: 'stats', id: p.revision })
      }
    }, 100)
    return () => {
      clearInterval(timer)
      job.current?.abort()
    }
  }, [r])
  const accepted =
    result?.kind === kind && result?.text === text ? result : null
  const a = accepted?.a?.report ? accepted.a : r.compiled
  const report = a.report
  const focus =
    report.rows[index] ??
    report.rows.find((x) => x.op === 'p.fmul') ??
    report.rows[0]
  const choose = (x) => {
    focusRow(x.id)
    setFn(x.fn)
  }
  const open = (id) => dock.open(id === 'Code' ? 'IR Studio' : id)
  const change = (k) => {
    store.dispatch(select(k))
    open('IR Studio')
    show(null)
    focusRow(-1)
    setFn('step')
  }
  const draft = (t) => {
    store.dispatch(edit(t))
    focusRow(-1)
    show(null)
  }
  const ctx = {
    report,
    bytes: a.bytes,
    measurement: metrics?.a === a ? metrics.value : null,
    choose,
    fn,
    setFn,
    focus,
    related: linkedRows(report, focus),
    matches: [],
    open,
    pin,
    setPin,
    sites: {},
    values: r.ui.state,
    id: a === r.compiled ? r.revisions.pulse : 'draft ' + result.id,
  }
  const live = r.voice.live
  const score = JSON.parse(r.programs.score)
  const patch = async (next) => {
    try {
      const s = JSON.stringify({ ...score, ...next }, null, 2)
      await r.apply('score', s)
      if (
        r.programs.score === s &&
        store.getState().drafts.score === JSON.stringify(score, null, 2)
      )
        store.dispatch(workspace.actions.syncScore(s))
    } catch (e) {
      r.error = String(e)
      refresh()
    }
  }
  async function run(apply = false) {
    if (busy) return
    const ac = new AbortController()
    job.current = ac
    install(apply)
    setBusy(true)
    try {
      const next = apply
        ? await r.apply(kind, text)
        : await r.verify(kind, text, ac.signal)
      if (!ac.signal.aborted) {
        show({ kind, text, a: next, apply, id: performance.now() })
        focusRow(-1)
        setFn(next.report?.rows.find((x) => x.op === 'p.fmul')?.fn ?? 'process')
      }
    } catch (e) {
      show({ kind, text, error: String(e) })
    } finally {
      setBusy(false)
    }
  }
  async function measure(profile) {
    try {
      const rate = live?.player.ctx.sampleRate ?? 48000
      const samples = phrase(
        new OfflineAudioContext(1, 128, rate),
        r.plan.bpm,
        r.plan,
      ).getChannelData(0)
      const { metrics } = await r.rpc('compiler', {
        wire: accepted?.a?.report ? text : r.programs.pulse,
        trial: { samples, profile, rate, values: r.ui.state },
      })
      setMetrics({ a, value: metrics })
    } catch (e) {
      r.error = String(e)
      refresh()
    }
  }
  const path = Object.keys(defaults)
  const rows = r.k.events
    .filter((e) =>
      root
        ? e.root === root
        : all || !['Snapshot', 'Reduce'].includes(e.method),
    )
    .slice(-100)
  const session = useRef({ kind, text, revision: r.revisions[kind], n: 0 })
  const before = session.current
  if (
    before.kind !== kind ||
    before.text !== text ||
    before.revision !== r.revisions[kind]
  )
    session.current = {
      kind,
      text,
      revision: r.revisions[kind],
      n: before.n + 1,
    }
  const id = session.current.n
  const environment = patchEnvironment(
    r,
    kind,
    text,
    ctx,
    draft,
    () => session.current.n === id,
  )
  const panels: any = {
    Agent: (
      <Agent
        ctx={{ ...ctx, id, text, environment, status: r.status, docs: [] }}
        file={null}
        bpm={score.bpm}
        player={null}
      />
    ),
    'Patch Studio': (
      <div className="instrument">
        <div className="line">
          <strong>{title}</strong>
          <span>
            {score.bpm} BPM · {score.wave}
          </span>
        </div>
        {r.ui.view.some((v) => v[2] === 'Play') && (
          <Melody
            plan={r.plan}
            score={score}
            live={live}
            tick={tick}
            patch={patch}
          />
        )}
        <View
          {...r.ui}
          emit={(n, v) => r.emit(n, v)}
          status={r.status}
          surface={<Surface rack={r} />}
        />
        <div className="line">
          <label>
            Master{' '}
            <input
              type="range"
              min="0"
              max=".6"
              step=".01"
              value={r.voice.volume}
              onChange={(e) => {
                r.voice.volume = +e.target.value
                if (live) live.player.master.gain.value = r.voice.volume
                refresh()
              }}
            />
          </label>
          <button
            onClick={() => {
              r.voice.dry = !r.voice.dry
              live?.player.bypass(r.voice.dry)
              refresh()
            }}
          >
            {r.voice.dry ? 'Bypassed' : 'Wet'}
          </button>
          <button onClick={() => patch({ bpm: Math.max(40, score.bpm - 5) })}>
            −5
          </button>
          <button onClick={() => patch({ bpm: Math.min(240, score.bpm + 5) })}>
            +5
          </button>
        </div>
        <div className="route">
          {path.map((k) => (
            <button key={k} aria-pressed={kind === k} onClick={() => change(k)}>
              {k} · {r.revisions[k]}
            </button>
          ))}
        </div>
        <div className="line">
          Patch #{r.score.revision} ·{' '}
          {live
            ? 'Voice ' + live.token + ' / patch #' + live.revision
            : 'Silent'}{' '}
          · {r.frames} frames
        </div>
      </div>
    ),
    'IR Studio': (
      <>
        <div className="tools">
          <select
            aria-label="Dialect"
            value={kind}
            onChange={(e) => change(e.target.value)}
          >
            {path.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select
            aria-label="Example"
            value=""
            onChange={(e) => draft(e.target.value)}
          >
            <option disabled value="">
              Examples
            </option>
            <option value={defaults[kind]}>Default</option>
            {kind === 'pulse' &&
              presets.map((p) => (
                <option key={p.name} value={JSON.stringify(p.program, null, 2)}>
                  {p.name}
                </option>
              ))}
            {kind === 'frame' && <option value={bars}>Bars</option>}
            {kind === 'aggregate' && <option value={denials}>Denials</option>}
            {kind === 'score' && <option value={glass}>Glass</option>}
          </select>
          <button className="btn" onClick={() => draft(r.programs[kind])}>
            Restore
          </button>
        </div>
        <Source
          kind={kind}
          text={text}
          installed={r.programs[kind]}
          draft={draft}
        >
          <div className="tools">
            <button className="btn" disabled={busy} onClick={() => run()}>
              Verify
            </button>
            <button
              className="btn solid"
              disabled={busy || !accepted?.a}
              onClick={() => run(true)}
            >
              Apply
            </button>
            {busy && !installing && (
              <button className="btn" onClick={() => job.current?.abort()}>
                Cancel
              </button>
            )}
            <span>
              {accepted?.error
                ? 'Rejected'
                : accepted?.apply
                  ? 'Applied'
                  : accepted?.a
                    ? 'Verified'
                    : text === r.programs[kind]
                      ? 'Installed'
                      : 'Draft'}{' '}
              · r{r.revisions[kind]}
            </span>
          </div>
          {accepted && (
            <div className="readout">
              {accepted.error ??
                (accepted.a.view
                  ? accepted.a.view.length + ' widgets'
                  : (accepted.a.report ?? accepted.a).work + ' work units')}
            </div>
          )}
          <Editor
            js={false}
            preset={kind}
            text={text}
            edit={draft}
            docs={[]}
            sites={{}}
            ready={
              kind === 'pulse' && (text === r.programs.pulse || !!accepted?.a)
            }
            site={kind === 'pulse' ? focus.site : null}
            pick={(keys) => {
              const row = report.rows.find(
                (x) => x.stage === 'Pulse' && keys.includes(x.site),
              )
              if (row) choose(row)
            }}
          />
        </Source>
      </>
    ),
    'System Inspector': (
      <>
        <div className="tools">
          <button className="btn" onClick={() => trace(0)}>
            {root ? 'Clear #' + root : 'All roots'}
          </button>
          <button className="btn" onClick={() => toggle(!all)}>
            {all ? 'Hide feeds' : 'Include feeds'}
          </button>
          <span>{r.k.outstanding} pending</span>
        </div>
        <div className="line counts">
          {r.counts.map((x, i) => (
            <span key={i}>
              {services[i] ?? i} <b>{x}</b>
            </span>
          ))}
        </div>
        <div className="ledger">
          {rows
            .slice()
            .reverse()
            .map((e) => (
              <button
                key={e.seq}
                title={
                  'Request ' +
                  e.request +
                  ' · ' +
                  e.program +
                  ' r' +
                  e.revision +
                  ' ' +
                  e.detail
                }
                onClick={() => {
                  trace(e.root)
                  if (e.program && e.revision === r.revisions[e.program])
                    change(e.program)
                }}
              >
                <small>#{e.root}</small>
                <span>
                  {e.from} → {e.to}
                </span>
                <b>
                  {e.method} <small>r{e.revision}</small>
                </b>
                <em>{e.phase}</em>
              </button>
            ))}
          {!rows.length && <p>Press Play or Count to trace a request.</p>}
        </div>
      </>
    ),
    Grants: (
      <article>
        {r.k.grants.map((g) => (
          <div className="permission" key={g.id}>
            <b>
              {g.from} → {g.to}
            </b>{' '}
            · {r.k.valid(g) ? 'Granted' : 'Revoked'}
            <p>{g.methods.join(' · ')}</p>
            <button
              disabled={!r.k.valid(g)}
              onClick={() => {
                r.k.revoke(g)
                refresh()
              }}
            >
              Revoke {g.to}
            </button>
          </div>
        ))}
        <p>
          Owner {r.owner.id} · {r.workers.size} workers · {r.dropped} dropped
        </p>
      </article>
    ),
    Graph: (
      <>
        <div className="line">
          {a === r.compiled ? 'Pulse r' + r.revisions.pulse : 'Pulse draft'} ·{' '}
          {report.work} work · {report.stateBytes} B state · {report.wasmBytes}{' '}
          B Wasm
        </div>
        <Graph ctx={ctx} />
      </>
    ),
    Why: <Why ctx={ctx} />,
    Perf: (
      <article>
        <h3>Offline render</h3>
        <button onClick={() => measure(false)}>Benchmark</button>{' '}
        <button onClick={() => measure(true)}>Profile</button>
        <p>Full phrase · includes buffer copies. Device CPU unavailable.</p>
        <pre>{JSON.stringify(ctx.measurement, null, 2)}</pre>
        <h3>Worklet</h3>
        <pre>{JSON.stringify(r.voice.stats, null, 2)}</pre>
      </article>
    ),
  }
  for (const stage of ['Pulse', 'Mid', 'Wasm'])
    panels[stage] = <Listing stage={stage} ctx={ctx} />
  return (
    <>
      {Object.entries(panels).map(([id, node]) =>
        createPortal(node as any, slots[id], id),
      )}
    </>
  )
}
