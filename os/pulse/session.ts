import {
  configureStore,
  createSlice,
  type PayloadAction,
} from '@reduxjs/toolkit'
import { unpackText } from '@go-go-golems/ctk-workbench'
import { blobText } from '@go-go-golems/ctk-workbench/page'
import { examples } from './examples'
import { presets } from './presets'
import type { Report, Site } from './inspection'
export const bank = [
  ...examples,
  ...presets.map((p) => ({ ...p, code: JSON.stringify(p.program, null, 2) })),
]
const empty = {
  keepDocs: false,
  wire: '',
  sites: {} as Record<string, Site>,
  docs: [] as any[],
  sequence: null as any,
}
const editor = createSlice({
  name: 'editor',
  initialState: {
    ...empty,
    text: '',
    preset: 0,
    id: 0,
    js: true,
    status: 'Starting',
    report: null as Report | null,
    focus: -1,
    history: [] as number[],
    matches: [] as number[],
    values: {} as Record<string, any>,
    measurement: null as any,
    measuring: false,
  },
  reducers: {
    draft(s, a) {
      const previous = s.docs
      Object.assign(s, a.payload, empty)
      if (a.payload.keepDocs) s.docs = previous
      s.report = null
      s.status = 'Edited'
      s.id++
      s.focus = -1
      s.matches = []
      s.history = []
      s.measurement = null
      s.measuring = false
    },
    compiling(s) {
      s.status = 'Compiling'
      s.report = null
      s.id++
      s.focus = -1
      s.history = []
      s.matches = []
      s.measurement = null
      s.measuring = false
    },
    accepted(s, a) {
      Object.assign(s, a.payload)
      s.status = 'Compiled'
      s.values = Object.fromEntries(
        s.report!.controls.map((c) => [c.name, c.value]),
      )
      const rows = s.report!.rows
      s.focus = (
        rows.find((r) => r.op === 'p.fmul') ??
        rows.find((r) => r.region === 'input') ??
        rows[0]
      ).id
    },
    choose(s, a: PayloadAction<number[]>) {
      if (s.focus !== a.payload[0]) s.history.push(s.focus)
      s.focus = a.payload[0]
      s.matches = a.payload
    },
    back(s) {
      s.focus = s.history.pop() ?? s.focus
      s.matches = []
    },
    failed(s, a) {
      s.status = a.payload
      s.report = null
    },
    update(s, a) {
      Object.assign(s, a.payload)
    },
  },
})
export const store = configureStore({ reducer: editor.reducer })
export type State = ReturnType<typeof store.getState>
export const { dispatch, getState } = store,
  actions = editor.actions
export let kernel: WebAssembly.Module | null = null,
  bytes: Uint8Array,
  processorURL = '',
  rate = 48000
let compiler: Worker,
  author: Worker | undefined,
  prefix = ''
function clear() {
  author?.terminate()
  author = undefined
  kernel = null
}
export function edit(
  text: string,
  js = getState().js,
  preset = getState().preset,
  keepDocs = true,
) {
  clear()
  dispatch(actions.draft({ text, js, preset, keepDocs, values: {} }))
}
export function select(preset: number) {
  edit(bank[preset].code, preset < examples.length, preset, false)
  compile()
}
export function compile(values: Record<string, any> = {}) {
  if (!compiler) return
  clear()
  dispatch(actions.compiling())
  const { id, text, js } = getState()
  if (!js) {
    compiler.postMessage({ type: 'install', id, wire: text })
    return
  }
  const { w, setup } = spawnAuthor(text, values)
  author = w
  let built = false
  w.onerror = (e) => {
    if (w !== author) return
    const line = e.lineno - setup.split('\n').length + 1
    clear()
    dispatch(
      actions.failed((line > 0 ? 'Line ' + line + ' · ' : '') + e.message),
    )
  }
  w.onmessage = ({ data }) => {
    if (w !== author || id !== getState().id) return
    if (data.docs && built) {
      dispatch(actions.update({ docs: data.docs }))
      return
    }
    if (!data.built || built) return
    built = true
    const { wire, sites, docs, sequence, controls, initial, watches } =
      data.built
    dispatch(actions.update({ wire, sites, docs, sequence: sequence ?? null }))
    compiler.postMessage({
      id,
      type: 'install',
      wire,
      controls,
      initial,
      watches,
    })
  }
}
export function adjust(name, value) {
  const values = { ...getState().values, [name]: value }
  dispatch(actions.update({ values }))
  author?.postMessage(values)
}
export async function boot() {
  const ctx = new AudioContext()
  rate = ctx.sampleRate
  await ctx.close()
  prefix = await unpackText(blobText('author')!)
  processorURL =
    'data:text/javascript;charset=utf-8,' +
    encodeURIComponent(await unpackText(blobText('processor')!))
  const url = URL.createObjectURL(
    new Blob([await unpackText(blobText('compiler')!)], {
      type: 'text/javascript',
    }),
  )
  compiler = new Worker(url)
  URL.revokeObjectURL(url)
  compiler.onerror = (e) =>
    dispatch(actions.failed(e.message || 'Compiler failed'))
  compiler.onmessage = ({ data }) => {
    if (data.id !== getState().id) return
    if (data.type === 'installed') {
      kernel = data.module
      bytes = data.bytes
      dispatch(
        actions.accepted({
          report: data.report,
          wire: !getState().js ? getState().text : getState().wire,
        }),
      )
    } else if (data.type === 'measured' || data.type === 'measurementError') {
      dispatch(
        actions.update({
          measurement: data.result ?? { error: data.error },
          measuring: false,
        }),
      )
    } else dispatch(actions.failed(data.error))
  }
  select(0)
}
export function measure(
  samples: Float32Array,
  profile: boolean,
  source: string,
) {
  const { id, values } = getState()
  compiler.postMessage(
    { id, type: 'measure', samples, profile, rate, values, source },
    [samples.buffer],
  )
}
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault()
    compile()
  }
})

function spawnAuthor(text: string, values: Record<string, any>) {
  const setup =
    prefix +
    '\nconst api=self.createPulse(' +
    (prefix.split('\n').length + 1) +
    ',' +
    JSON.stringify(values) +
    ',' +
    rate +
    ');const pulse=api.pulse;\n'
  const code =
    setup +
    text +
    '\n;postMessage({built:api.finish()});self.onmessage=e=>postMessage({docs:api.describe(e.data,' +
    rate +
    ')});\n//# sourceURL=pulse-draft.js'
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
  const w = new Worker(url)
  URL.revokeObjectURL(url)

  return { w, setup }
}

// Preview is a separate request on the same compiler. Never replace the
// installed artifact or send the proposed module to the audio graph.
export function preview(
  text: string,
  signal: AbortSignal,
  done: (result: any) => void,
  trial?: {
    values: Record<string, any>
    render?: (sequence: any) => Float32Array
    profile: boolean
  },
) {
  const { js, values } = getState()
  const { port1, port2 } = new MessageChannel()
  let candidate: Worker | undefined
  function close() {
    candidate?.terminate()
    port1.close()
  }
  signal.addEventListener('abort', close, { once: true })
  port1.onmessage = ({ data }) => {
    close()
    done(data)
  }
  function send(built) {
    candidate?.terminate()
    const { wire, controls, initial, watches } = built
    let samples
    try {
      samples = trial?.render?.(built.sequence)
    } catch (e) {
      close()
      done(String(e))
      return
    }
    compiler.postMessage(
      {
        type: 'preview',
        wire,
        controls,
        initial,
        watches,
        trial: trial
          ? { samples, profile: trial.profile, rate, values: trial.values }
          : null,
      },
      [port2],
    )
  }
  if (!js) return send({ wire: text })
  candidate = spawnAuthor(text, trial?.values ?? values).w
  candidate.onmessage = ({ data }) => {
    if (data.built) send(data.built)
  }
  candidate.onerror = (e) => {
    close()
    done(e.message)
  }
}
