import { Agent } from './AgentPanel'
import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { Provider, useSelector } from 'react-redux'
import { Dock, R, C, T } from '@go-go-golems/ctk-workbench/page'
import { Player, notes } from './audio'
import { Editor } from './Editor'
import { Listing, Why, Graph, linkedRows } from './Trace'
import { Parameters, Docs, Performance, Proof } from './Panels'
import {
  boot,
  bank,
  store,
  type State,
  compile,
  select,
  dispatch,
  actions,
  edit,
  kernel,
  bytes,
  processorURL,
} from './session'

const slots = Object.fromEntries(
  [
    'Code',
    'Monitor',
    'Controls',
    'Why',
    'Pulse',
    'Mid',
    'Wasm',
    'Graph',
    'Proof',
    'Perf',
    'Docs',
    'Wire',
    'Notes',
    'Agent',
  ].map((k) => [k, document.createElement('div')]),
)
const editorTabs = ['Code', 'Wire', 'Docs', 'Notes', 'Agent']
const traceTabs = ['Pulse', 'Mid', 'Wasm', 'Graph', 'Proof', 'Perf']
const dock = new Dock({
  root: document.querySelector('main')!,
  key: 'pulse.studio',
  initial: 'listen',
  views: Object.fromEntries(
    Object.entries(slots).map(([title, node]) => [
      title,
      {
        title,
        render(el: HTMLElement) {
          el.replaceChildren(node)
        },
      },
    ]),
  ),
  layouts: {
    listen: {
      title: 'Listen',
      about: 'Code, signal and live controls',
      make: () =>
        R([
          T(editorTabs.slice(), 0.36),
          C(
            [
              R([T(['Monitor'], 0.64), T(['Controls', 'Why'], 0.36)]),
              T(traceTabs.slice()),
            ],
            0.64,
          ),
        ]),
    },
    trace: {
      title: 'Trace',
      about: 'Follow a value through the compiler',
      make: () =>
        R([
          T(editorTabs.slice()),
          C([T(['Graph', 'Monitor']), T(['Why', 'Controls', 'Proof', 'Perf'])]),
          C([T(['Pulse']), T(['Mid', 'Wasm'])]),
        ]),
    },
    inspect: {
      title: 'Lowering',
      about: 'Compare compiler stages',
      make: () =>
        R([
          T(['Pulse', 'Code', 'Wire']),
          T(['Mid', 'Wasm']),
          C([
            T(['Graph', 'Monitor', 'Controls']),
            T(['Why', 'Proof', 'Perf', 'Docs', 'Notes', 'Agent']),
          ]),
        ]),
    },
  },
})
dock.build()
function Scope({
  player,
  synth,
  spectrum,
}: {
  spectrum: boolean
  player: Player | null
  synth: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!,
      g = canvas.getContext('2d')!
    const data = new Float32Array(player?.input.fftSize ?? 0)
    const bins = new Uint8Array(player?.input.frequencyBinCount ?? 0)
    let frame: number
    function draw() {
      frame = requestAnimationFrame(draw)
      if (!canvas.clientWidth) return
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        d = devicePixelRatio
      if (
        canvas.width !== Math.round(w * d) ||
        canvas.height !== Math.round(h * d)
      ) {
        canvas.width = Math.round(w * d)
        canvas.height = Math.round(h * d)
      }
      g.setTransform(d, 0, 0, d, 0, 0)
      g.clearRect(0, 0, w, h)
      const accent = getComputedStyle(canvas).getPropertyValue('--accent')
      const ink = getComputedStyle(canvas).color
      for (let i = 0; i < 2; i++) {
        const y = h * (0.25 + 0.5 * i)
        g.fillStyle = i ? accent : ink
        g.font = 'bold 11px Arial'
        g.fillText(i ? '02   PROCESSED' : '01   INPUT', 12, y - h * 0.25 + 18)
        if (spectrum && player) {
          const analyser = i ? player.output : player.input
          analyser.getByteFrequencyData(bins)
          for (let j = 0; j < bins.length; j++) {
            const left = (w * Math.log1p(j)) / Math.log1p(bins.length)
            const right = (w * Math.log1p(j + 1)) / Math.log1p(bins.length)
            g.fillRect(
              left,
              y + h * 0.2,
              right - left,
              (-h * 0.35 * bins[j]) / 255,
            )
          }
          g.fillText(
            'Log frequency   ·   ' +
              Math.round(player.ctx.sampleRate / 2) +
              ' Hz max',
            140,
            y - h * 0.25 + 18,
          )
          continue
        }
        if (player)
          (i ? player.output : player.input).getFloatTimeDomainData(data)
        g.strokeStyle = g.fillStyle
        g.beginPath()
        if (!data.length) {
          g.moveTo(0, y)
          g.lineTo(w, y)
        }
        for (let j = 0; j < data.length; j++)
          g.lineTo((j * w) / data.length, y - data[j] * h * 0.21)
        g.stroke()
      }
      if (synth) {
        const active = player?.duration
          ? Math.floor(
              (((player.ctx.currentTime - player.started) / player.duration) %
                1) *
                (player.sequence?.events.length ?? notes.length),
            )
          : -1
        const pattern =
          player?.sequence?.events?.map((e) => e?.midi ?? 41) ?? notes
        pattern.forEach((n, i) => {
          g.fillStyle = active === i ? accent : ink
          g.fillRect(
            (i * w) / pattern.length + 1,
            h - 4 - (n - 41) * 0.55,
            w / pattern.length - 2,
            3 + (n - 41) * 0.55,
          )
        })
      }
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [player, synth, spectrum])
  return <canvas ref={ref} aria-label="Input and processed waveforms" />
}

function App() {
  const state = useSelector((s: State) => s)
  const { text, preset, id, status, report, js, sites, docs, values } = state
  const [spectrum, setSpectrum] = useState(false)
  const [stats, setStats] = useState<any>()
  const [pin, setPin] = useState<any>()
  const [fn, setFn] = useState('step')
  const focus = report?.rows[state.focus]
  useEffect(() => {
    if (focus) setFn(focus.fn)
  }, [focus])
  const choose = (r) => dispatch(actions.choose([r.id]))
  const pick = (keys) => {
    const ids = keys
      .map(
        (key) =>
          report?.rows.find((r) => r.stage === 'Pulse' && r.site === key)?.id,
      )
      .filter(Number.isInteger)
    if (ids?.length) dispatch(actions.choose(ids))
  }
  const ctx = {
    ...state,
    pin,
    setPin,
    focus,
    choose,
    pick,
    related: report ? linkedRows(report, focus) : new Set(),
    bytes,
    fn: report?.blocks['Pulse/' + fn] ? fn : 'process',
    setFn,
    open: (v) => dock.open(v),
  }

  const [player, setPlayer] = useState<Player | null>(null)
  const [audio, setAudio] = useState('Stopped')
  const [dry, setDry] = useState(false),
    [volume, setVolume] = useState(0.15)
  const [file, setFile] = useState<File | null>(null),
    [bpm, setBpm] = useState(120)
  const active = useRef<Player | null>(null)
  function stop() {
    active.current?.stop()
    active.current = null
    setPlayer(null)
    setAudio('Stopped')
  }
  async function play() {
    if (!kernel) return
    stop()
    try {
      setStats(null)
      const p = new Player({
        id,
        controls: report!.controls,
        values,
        initial: report!.initial,
        sequence: state.sequence,
        stats: (data) => {
          if (active.current === p) setStats(data)
        },
      })
      active.current = p
      setPlayer(p)
      setAudio('Loading')
      function fail(message: string) {
        if (active.current === p) {
          stop()
          setAudio(message)
        }
      }
      await p
        .start(processorURL, kernel, file, bpm, volume, dry, fail)
        .catch((e) => fail(String(e)))
      if (active.current === p)
        setAudio(
          'Playing #' +
            id +
            ' · ' +
            bank[preset].name +
            ' · ' +
            p.ctx.sampleRate +
            ' Hz',
        )
    } catch (e) {
      stop()
      setAudio(String(e))
    }
  }

  useEffect(() => {
    if (!player) return
    const tick = () =>
      player.node?.port.postMessage({ type: 'stats', id: player.revision })
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [player])
  const panels = {
    Monitor: (
      <section className="monitor">
        <div className="tools">
          <button
            className="btn"
            onClick={() => {
              stop()
              setFile(null)
            }}
          >
            Synth
          </button>
          <label className="btn">
            Open WAV
            <input
              type="file"
              accept=".wav,audio/wav"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) {
                  stop()
                  setFile(f)
                }
                e.target.value = ''
              }}
            />
          </label>
          {file ? (
            <strong>{file.name}</strong>
          ) : (
            <label>
              Tempo{' '}
              <input
                type="range"
                min="60"
                max="180"
                value={bpm}
                onChange={(e) => {
                  stop()
                  setBpm(+e.target.value)
                }}
              />{' '}
              {bpm} BPM
            </label>
          )}
          <span className="sp" />
          <button
            className={'btn ' + (dry ? 'solid' : '')}
            onClick={() => {
              player?.bypass(!dry)
              setDry(!dry)
            }}
          >
            {dry ? 'Dry · bypassed' : 'Wet · Pulse'}
          </button>
          <label>
            Level{' '}
            <input
              type="range"
              value={volume}
              min="0"
              max="1"
              step=".01"
              onChange={(e) => {
                const v = +e.target.value
                setVolume(v)
                if (player) player.master.gain.value = v
              }}
            />
          </label>
        </div>
        <Scope player={player} synth={!file} spectrum={spectrum} />
        <div className="readout">
          <span>{audio}</span>
          <span className="sp" />
          <button className="btn" onClick={() => setSpectrum(!spectrum)}>
            {spectrum ? 'Waveforms' : 'Spectrum'}
          </button>
        </div>
      </section>
    ),

    Code: (
      <>
        <div className="tools mini">
          <strong>{js ? 'JavaScript' : 'Pulse JSON'}</strong>
          <span className="sp" />
          <button className="btn" onClick={() => select(preset)}>
            Restore
          </button>
          <button className="btn" onClick={() => dock.open('Docs')}>
            API
          </button>
        </div>
        <Editor
          {...{
            text,
            js,
            sites,
            preset,
            docs,
            pick,
            edit,
            ready: !!report,
            site: focus?.site,
          }}
        />
      </>
    ),
    Wire: report && (
      <>
        <div className="tools mini">
          <button
            className="btn"
            onClick={() => {
              edit(state.wire, false, preset, false)
              compile()
              dock.open('Code')
            }}
          >
            Edit as raw JSON (drops control bindings)
          </button>
        </div>
        <pre>{state.wire}</pre>
      </>
    ),
    Pulse: report && <Listing stage="Pulse" ctx={ctx} />,
    Mid: report && <Listing stage="Mid" ctx={ctx} />,
    Wasm: report && <Listing stage="Wasm" ctx={ctx} />,
    Why: report && <Why ctx={ctx} />,
    Graph: report && <Graph ctx={ctx} />,
    Proof: report && <Proof ctx={ctx} />,
    Controls: report && <Parameters ctx={ctx} player={player} />,
    Docs: <Docs docs={docs} />,
    Perf: report && <Performance {...{ ctx, file, bpm, player, stats }} />,
    Agent: <Agent {...{ ctx, file, bpm, player }} />,
    Notes: (
      <article>
        <h2>{bank[preset].name}</h2>
        <p>{bank[preset].note}</p>
        <p>
          Choose Load &amp; play to hear the current build. Toggle Wet to
          bypass. Live controls update this revision. Changes marked Rebuild
          need a new load.
        </p>
        <p>
          Click Trace, then choose a source line or instruction. Follow inputs
          and users in Graph. Use Back to return.
        </p>
        <p>
          Ctrl/⌘ + Enter compiles. Ctrl + Space offers completions. Presets
          replace edits. Only run JavaScript you trust.
        </p>
      </article>
    ),
  }
  return (
    <>
      <div className="tools top">
        <b className="logo">
          PULSE<span> /</span>
        </b>
        <select
          aria-label="Processor preset"
          value={preset}
          onChange={(e) => select(+e.target.value)}
        >
          {bank.map((p, i) => (
            <option key={i} value={i}>
              {p.name}
            </option>
          ))}
        </select>
        <button className="btn" onClick={() => compile()}>
          Compile
        </button>
        <button className="btn solid" disabled={!report} onClick={play}>
          ▶ Load &amp; play
        </button>
        <button className="btn" disabled={!player} onClick={stop}>
          ■ Stop
        </button>
        <button
          className="btn"
          disabled={!state.history.length}
          onClick={() => dispatch(actions.back())}
        >
          ← Back
        </button>
        <button className="btn" onClick={() => dock.applyLayout('trace')}>
          Trace
        </button>
        <span className="sp" />
        <button
          className="btn"
          onClick={(e) => dock.layoutMenu(e.currentTarget)}
        >
          Layout ▾
        </button>
        <button
          className="btn"
          onClick={() => {
            const root = document.documentElement
            root.dataset.theme =
              root.dataset.theme === 'dark' ? 'light' : 'dark'
          }}
        >
          ◐ Theme
        </button>
      </div>
      <div className={'readout ' + (report ? 'ok' : '')} role="status">
        CTK / #{id} · {status}{' '}
        {report &&
          ' · ' +
            report.work +
            ' / 20000 work · ' +
            report.stateBytes +
            ' / 4096 state B · ' +
            report.wasmBytes +
            ' B Wasm'}
      </div>
      {Object.entries(panels).map(([title, panel]) =>
        createPortal(panel ?? <article>{status}</article>, slots[title], title),
      )}
    </>
  )
}
createRoot(document.querySelector('header')!).render(
  <Provider store={store}>
    <App />
  </Provider>,
)
boot().catch((e) => dispatch(actions.failed(String(e))))
