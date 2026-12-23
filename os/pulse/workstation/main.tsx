import './review'
import { flushSync } from 'react-dom'
import { capture } from './capture'
import { registerSlop } from './slop'
import { registerAgent } from './agent'
import { codingProfile } from './coding'
import { backgroundRows, taskFor, startService, stopAll } from './background'
import { supervision } from './supervision'
import { streamCount } from './runtime'
import './workflow'
import { desktop } from './desktop'
import { registerWorkspace } from './archive'
import { installed, persist, durable } from './files'
function preference() {
  try {
    return localStorage.getItem('patchos.theme') === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}
function remember(theme) {
  try {
    localStorage.setItem('patchos.theme', theme)
  } catch {}
}
import { registerBuilder } from './projects'
import { registerNavigation } from './navigation'
import { initializeImages, bindImages, sweepImages } from './wasm'
import { bootCosts } from './performance'
import { source } from '../os/host'
import { reviewPrograms } from './programs'
import { unlock } from './instrument'
import { Home, Icon } from './Home'
import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { configureStore, createSlice } from '@reduxjs/toolkit'
import { Provider, useSelector } from 'react-redux'
import { snapshot, mount, mode, scope } from './files'
import { connect, checkPackage, verify, broker } from './runtime'
import { View } from './View'

const slice = createSlice({
  name: 'desktop',
  initialState: { wins: [] as any[], theme: preference() },
  reducers: {
    open(s, a) {
      s.wins.push(a.payload)
    },
    focus(s, a) {
      const i = s.wins.findIndex((w) => w.id === a.payload)
      if (i < 0) return
      const [w] = s.wins.splice(i, 1)
      w.hidden = false
      s.wins.push(w)
    },
    change(s, a) {
      Object.assign(
        s.wins.find((w) => w.id === a.payload.id),
        a.payload,
      )
    },
    remove(s, a) {
      s.wins = s.wins.filter((w) => w.id !== a.payload)
    },
    theme(s) {
      s.theme = s.theme === 'light' ? 'dark' : 'light'
    },
  },
})
const store = configureStore({ reducer: slice.reducer })
const dispatch = (name, payload?) =>
  store.dispatch(slice.actions[name](payload))
let lastTheme = store.getState().theme
store.subscribe(() => {
  const theme = store.getState().theme
  if (theme !== lastTheme) remember((lastTheme = theme))
})
const active = new Map<number, any>()
const bundles = new Map<string, any>()
const generations = new WeakMap<object, number>()
let shippedStudio
const shipped = new WeakSet<object>()
const desktopTools = new WeakSet<object>()
let generation = 0
function executable(b) {
  return b?.programs.some((p) => p.dialect === 'ctk-js/1')
}
function requiresApproval(b) {
  return (
    b &&
    !desktopTools.has(b) &&
    (b.manifest.requires.length || (executable(b) && !shipped.has(b)))
  )
}
let serial = 0
function windows() {
  return store.getState().wins.map(({ id, title, hidden }) => {
    const w = active.get(id)
    return {
      id,
      title,
      hidden: !!hidden,
      owner: w.api.owner.id,
      mountRequest: w.mountRequest,
      app: w.app.bundle?.manifest.id,
      program: w.model?.view,
      realm: w.renderer === 'view/1' ? 'Worker' : 'Host',
      subscriptions: streamCount(w.api.owner.id),
      renderer: w.renderer,
      engine: w.session?.engine,
      calls: w.session?.count?.(),
      debug: w.app.bundle.manifest.debug === true,
      asyncRevision: w.session?.version?.(),
      revision: w.revision ?? 0,
    }
  })
}
// Inspector rights are reserved for trusted desktop tools. UI snapshots contain local model data.
function apps() {
  return [
    ...Array.from(bundles.values(), (bundle) => ({
      title: bundle.manifest.title,
      bundle,
      description: bundle.manifest.id,
      generation: generations.get(bundle),
    })),
  ]
}
registerWorkspace({
  theme: () => store.getState().theme,
  toggle: () => dispatch('theme'),
  canClose: () =>
    ![...active.values()].some((x) => x.ctx.canClose?.() === false),
  async restart(theme) {
    remember(theme)
    stopAll()
    for (const id of active.keys()) await release(id, true)
    if (durable()) return location.reload()
    bundles.clear()
    await loadPackages()
    if (store.getState().theme !== theme) dispatch('theme')
    else dispatch('focus', -1)
  },
})
registerSlop()
registerAgent({ code: codingProfile })
registerBuilder((bundle, install, ctx) =>
  request(
    { bundle, title: bundle.manifest.title, preview: !install },
    install,
    undefined,
    ctx,
  ),
)
registerNavigation(apps, openByTitle, download)
supervision({
  windows,
  active,
  bundles,
  release,
  launch: (id, input) => {
    const target = apps().find((a) => a.bundle.manifest.id === id)
    if (!target) throw Error('Application unavailable')
    if (requiresApproval(target.bundle)) request(target, false, input)
    else return manager.open(target, input)
  },
})
const manager = desktop({
  install: savePackage,
  active,
  allocate,
  apps,
  release,
  dispatch,
  windows,
  resolve: (id) => apps().find((a) => manager.key(a) === id),
  focusId: () =>
    store
      .getState()
      .wins.filter((w) => !w.hidden)
      .at(-1)?.id,
  inspect: ({ id }) => {
    const w = active.get(id)
    if (!w) throw Error('Window closed')
    const summary = windows().find((r) => r.id === id)
    if (!w.model) return summary
    const b = w.app.bundle
    const program = (name) => b.programs.find((p) => p.name === name)
    return structuredClone({
      ...summary,
      app: b.manifest.id,
      version: b.manifest.version,
      source: b.source,
      view: program(w.model.view),
      analysis: w.session.analysis,
      actions: w.model.handlers?.map((h) => program(h.program)),
      ...w.session.inspect?.(),
      assets: b.programs.filter(
        (p) => !['view/1', 'action/1', 'ctk-js/1'].includes(p.dialect),
      ),
      ...w.commit,
    })
  },
})
let warnUser: (message: string) => void = console.error
function problem(e) {
  warnUser(String(e))
}
function open(app, input?, directory?) {
  return manager.open(app, input, directory).catch(problem)
}
function openByTitle(title, input?) {
  const target = apps().find((a) => a.title === title)
  if (!target) throw Error('Application unavailable: ' + title)
  if (requiresApproval(target.bundle)) request(target, false, input)
  else return open(target, input)
}
function close(id) {
  return manager.control('close', id).catch(problem)
}
function download(name, data) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 0)
}
async function release(id, force = false) {
  const entry = active.get(id)
  if (!entry || (!force && entry.ctx.canClose?.() === false)) return
  if (!force && entry.ctx.discard) await entry.ctx.discard()
  if (!active.has(id)) return
  // React can run guest effect disposers during unmount.
  flushSync(() => dispatch('remove', id))
  entry.session?.close()
  if (entry.event) broker.revoke(entry.event)
  active.delete(id)
  if (![...active.values()].some((x) => x.api === entry.api)) entry.api.close()
}
function allocate(app, input, directory, ready) {
  const bundle = app.bundle,
    m = bundle?.manifest
  const api = connect(m.id, m.requires)
  api.fault = (message) => {
    problem(message)
    for (const [id, w] of active) if (w.api === api) release(id, true)
  }
  if (directory) {
    try {
      scope(api.owner.id, directory)
    } catch (e) {
      api.close()
      throw e
    }
  }
  if (m.service) return startService(app, api, directory, ready)
  return {
    app,
    api,
    create(model) {
      const id = ++serial,
        win = m?.windows.find((x) => x.name === model.window),
        offset = active.size % 6
      const ctx = { directory, input }
      const renderer = bundle.programs.find(
        (p) => p.name === model.view,
      ).dialect
      active.set(id, { app, model, api, ctx, renderer })
      const width = Math.min(win?.width ?? app.width ?? 830, innerWidth - 32),
        height = Math.min(win?.height ?? app.height ?? 570, innerHeight - 132)
      return {
        id,
        title: win?.title ?? app.title,
        x: Math.max(
          0,
          Math.min(
            innerWidth - width,
            Math.max(190, (innerWidth - width) / 2) + offset * 22,
          ),
        ),
        y: Math.min(Math.max(0, innerHeight - height - 102), 38 + offset * 28),
        width,
        height,
      }
    },
  }
}
async function savePackage(b) {
  const checked = await checkPackage(b)
  if (checked.manifest.id.startsWith('native:'))
    throw Error('Reserved application ID')
  const prior = backgroundRows().find((b) => b.app === checked.manifest.id)
  const next = checked.manifest.service
  if (
    next &&
    backgroundRows().some(
      (b) =>
        b.endpoint === 'service:' + next.name && b.app !== checked.manifest.id,
    )
  )
    throw Error('Service name in use')
  await persist(checked)
  if (prior) taskFor(prior.owner)?.api.close()
  const generation = register(checked)
  bindImages(checked)
  sweepImages()
  return generation
}
function register(b) {
  verify(b)
  if (b.manifest.id.startsWith('native:'))
    throw Error('Reserved application ID')
  bundles.set(b.manifest.id, b)
  generations.set(b, ++generation)
  return generation
}
type Decision = { allow: boolean; dir?: string }
let request: (
  app,
  install?: boolean,
  input?: any,
  ctx?: import('../os/kernel').Context,
) => Promise<{ approved: boolean }>
function ProgramPermission({ review, finish }) {
  const ref = React.useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current!.showModal(), [])
  const { caller, service, previous, preview } = review
  const { build, plan, input } = preview
  const verb = previous ? 'Replace' : 'Install'
  return (
    <dialog
      className="permission program-review"
      ref={ref}
      onCancel={() => finish(false)}
    >
      <small>PATCHOS / PROGRAM REVIEW</small>
      <h2>
        {verb} · {service}
      </h2>
      <p>
        {caller} · Build #{build.id} · {build.language} → {build.ir.dialect}
      </p>
      {previous && <p>Replaces installation #{previous} in this process.</p>}
      {service === 'scheduler' ? (
        <p>
          Dispatch every {plan.everyMs} ms
          <br />
          <b>{plan.order.join(' → ')}</b>
        </p>
      ) : (
        <p>
          Play {plan.events.length} notes · {plan.seconds.toFixed(2)} s per loop
          · {input.bpm} BPM · tone {input.tone}
        </p>
      )}
      <details>
        <summary>Source and input</summary>
        <pre>
          {typeof build.source === 'string'
            ? build.source
            : JSON.stringify(build.source, null, 2)}
          {'\n'}
          {JSON.stringify(input, null, 2)}
        </pre>
      </details>
      <div className="line">
        <i />
        <button onClick={() => finish(false)}>Cancel</button>
        <button className="primary" onClick={() => finish(true)}>
          {verb} program
        </button>
      </div>
    </dialog>
  )
}
function Permission({ app, install, finish }) {
  const folders = snapshot().filter((x) => !x.deleted && x.kind === 'directory')
  const need = app.bundle.manifest.requires.some(
    (r) => r.source === 'builtin:files',
  )
  const [dir, select] = useState('Documents')
  const ref = React.useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current!.showModal(), [])
  return (
    <dialog className="permission" ref={ref} onCancel={() => finish(false)}>
      <small>PATCHOS / ACCESS REQUEST</small>
      <h2>{app.title}</h2>
      {install && (
        <p>
          {bundles.has(app.bundle.manifest.id) ? 'Replace' : 'Install'}{' '}
          <strong>{app.bundle.manifest.id}</strong> in this workspace and launch
          it. Existing windows keep their current code.
        </p>
      )}
      {app.preview && <p>Temporary preview · No installation</p>}
      {app.bundle.manifest.service && (
        <p>
          Background service · Runs until stopped in System Inspector →
          Processes. Restarting invalidates existing clients.
        </p>
      )}
      {app.bundle.manifest.requires.some((r) =>
        [
          'builtin:process',
          'builtin:telemetry',
          'builtin:debug',
          'builtin:trace',
        ].includes(r.source),
      ) && (
        <p>
          <b>System access</b> · Can read application data, trace requests,
          debug handlers and stop other processes.
        </p>
      )}
      {executable(app.bundle) && (
        <p>
          <b>Trusted JavaScript · CTK React</b>
          <br />
          Runs on the desktop thread with access to the browser page. Only
          launch code you trust.
        </p>
      )}
      {app.bundle.manifest.requires.map((r) => (
        <p key={r.name}>
          <b>{r.source}</b>
          <br />
          {r.rights.join(' · ')}
        </p>
      ))}
      {app.bundle.manifest.requires.some(
        (r) => r.source === 'builtin:workspace',
      ) && (
        <p>
          <b>Whole workspace</b> · Archive operations include all folders,
          installed packages and recovery drafts.
        </p>
      )}
      {app.bundle.manifest.requires.some(
        (r) => r.source === 'builtin:ui' && r.rights.includes('inspect'),
      ) && (
        <p>
          <b>Window inspection</b> · Can read other applications' source and
          live state.
        </p>
      )}
      {need && (
        <label>
          Allow access inside
          <select value={dir} onChange={(e) => select(e.target.value)}>
            {folders.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name} {n.id === 'root' ? '(whole workspace)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="line">
        <i />
        <button onClick={() => finish(false)}>Cancel</button>
        <button
          className="primary"
          onClick={() => finish(true, need ? dir : undefined)}
        >
          {install ? 'Install and launch' : 'Allow and launch'}
        </button>
      </div>
    </dialog>
  )
}
class Boundary extends React.Component<any, any> {
  state = { error: '' }
  static getDerivedStateFromError(e) {
    return { error: String(e) }
  }
  render() {
    return this.state.error ? (
      <output>{this.state.error}</output>
    ) : (
      this.props.children
    )
  }
}
function beginMove(e: React.PointerEvent<HTMLDivElement>, w) {
  if (
    w.max ||
    !e.isPrimary ||
    e.button !== 0 ||
    (e.target as Element).closest('button')
  )
    return
  const { pointerId, clientX, clientY, currentTarget: bar } = e
  const listeners = new AbortController()
  const options = { signal: listeners.signal, capture: true }
  let moving = false
  function end(ev: PointerEvent | FocusEvent) {
    if ('pointerId' in ev && ev.pointerId !== pointerId) return
    listeners.abort()
    if (!moving) return
    if (bar.hasPointerCapture(pointerId)) bar.releasePointerCapture(pointerId)
    const latest = store.getState().wins.find((x) => x.id === w.id)
    if (latest && (latest.x !== w.x || latest.y !== w.y))
      manager
        .control('setBounds', w.id, { x: latest.x, y: latest.y })
        .catch(problem)
  }
  function move(ev: PointerEvent) {
    if (ev.pointerId !== pointerId) return
    if (!(ev.buttons & 1) || !bar.isConnected) return end(ev)
    const dx = ev.clientX - clientX,
      dy = ev.clientY - clientY
    if (!moving) {
      // Same click tolerance as CTK's dock tabs (page/dock.ts).
      if (Math.hypot(dx, dy) < 6) return
      bar.setPointerCapture(pointerId)
      moving = true
    }
    dispatch('change', {
      id: w.id,
      x: Math.max(0, Math.min(innerWidth - bar.offsetWidth, w.x + dx)),
      y: Math.max(0, Math.min(innerHeight - 140, w.y + dy)),
    })
  }
  window.addEventListener('pointermove', move, options)
  window.addEventListener('pointerup', end, options)
  window.addEventListener('pointercancel', end, options)
  window.addEventListener('blur', end, { signal: listeners.signal })
  bar.addEventListener('lostpointercapture', end, options)
}
function Window({ w, z }) {
  const { app, api, session } = active.get(w.id)
  const zoom = () =>
    manager.control('maximize', w.id, { max: !w.max }).catch(problem)
  return (
    <section
      className="window"
      aria-label={w.title}
      data-engine={session?.engine}
      style={{
        display: w.hidden ? 'none' : 'flex',
        zIndex: z + 1,
        ...(w.max
          ? { inset: 0 }
          : { left: w.x, top: w.y, width: w.width, height: w.height }),
      }}
      onPointerDownCapture={() => manager.focus(w.id)?.catch(problem)}
    >
      <div
        className="title"
        onDoubleClick={(e) => {
          if (!(e.target as Element).closest('button')) zoom()
        }}
        onPointerDown={(e) => beginMove(e, w)}
      >
        <span className="dot" />
        <strong>{w.title}</strong>
        <small>#{w.id}</small>
        {session?.engine && (
          <small
            title={
              session.engine +
              ' · ' +
              session.wasm.image.bytes.length +
              ' bytes'
            }
          >
            Wasm
          </small>
        )}
        <i />
        {
          <button
            className="source"
            title="View source and IR"
            onClick={() =>
              openByTitle('System Inspector', {
                window: w.id,
                component: !!session?.element,
                title: app.title,
                id: app.bundle?.manifest.id,
              })
            }
          >
            &lt;/&gt;
          </button>
        }
        <button
          title="Minimize"
          onClick={() => manager.control('minimize', w.id).catch(problem)}
        >
          −
        </button>
        <button title="Maximize" onClick={zoom}>
          □
        </button>
        <button title="Close" onClick={() => close(w.id)}>
          ×
        </button>
      </div>
      <div className="content">
        <Boundary>
          {session?.element ?? (
            <View
              snapshot={active.get(w.id).commit}
              send={(data) => manager.event(w.id, data)}
              owner={api.owner.id}
            />
          )}
        </Boundary>
      </div>
    </section>
  )
}
function Desktop() {
  const { wins, theme } = useSelector((s: any) => s)
  const [pending, ask] = useState<any>()
  const reviewing = React.useRef(false)
  async function decide(content, ctx): Promise<Decision> {
    if (reviewing.current) {
      if (ctx) throw Error('Finish the open access request first')
      return { allow: false }
    }
    reviewing.current = true
    const resume = ctx?.holdDeadline?.()
    try {
      return await new Promise<Decision>((resolve) => {
        const cancel = () => finish(false)
        function finish(allow, dir?) {
          ctx?.signal.removeEventListener('abort', cancel)
          ask(null)
          resolve({ allow, dir })
        }
        ctx?.signal.addEventListener('abort', cancel, { once: true })
        ask({ ...content, finish })
      })
    } finally {
      resume?.()
      reviewing.current = false
    }
  }
  reviewPrograms(async (review, ctx) => {
    const { allow } = await decide({ review }, ctx)
    if (allow && review.service === 'synth') await unlock()
    return allow
  })
  request = async (app, install = false, input, ctx) => {
    try {
      const { allow, dir } = await decide({ app, install }, ctx)
      if (!allow || ctx?.signal.aborted) return { approved: false }
      if (
        app.bundle.manifest.requires.some((r) => r.source === 'builtin:synth')
      )
        void unlock()
      const { generation } = install ? await manager.install(app.bundle) : app
      void open({ ...app, generation }, input, dir)
      return { approved: true }
    } catch (e) {
      if (ctx) throw e
      problem(e)
      return { approved: false }
    }
  }
  const [error, warn] = useState('')
  const [time, clock] = useState(new Date())
  const [menu, show] = useState(false)
  warnUser = warn
  const listed = apps().filter((a) => !a.bundle.manifest.service)
  const launch = (a, input?) => {
    try {
      if (requiresApproval(a.bundle)) request(a, false, input)
      else open(a, input)
      show(false)
      warn('')
    } catch (e) {
      warn(String(e))
    }
  }
  useEffect(() => {
    const timer = setInterval(() => clock(new Date()), 1000)
    const key = (e) => {
      const list = store.getState().wins.filter((w) => !w.hidden)
      if (e.key === 'Escape') show(false)
      if (e.altKey && e.key === 'w' && list.length) close(list.at(-1).id)
      if (e.altKey && e.key === 'Tab' && list.length)
        manager.focus(list[0].id)?.catch(problem)
    }
    window.addEventListener('keydown', key)
    return () => {
      clearInterval(timer)
      window.removeEventListener('keydown', key)
    }
  }, [])
  return (
    <div className="shell" data-theme={theme}>
      <header>
        <b>
          Patch<span>OS</span>
        </b>
        <button onClick={() => show(!menu)}>Applications ▾</button>
        <small>WORKSTATION / 03</small>
        <i />
        {capture.enabled && (
          <button
            className="recording"
            onClick={() => {
              capture.toggle()
              clock(new Date())
            }}
          >
            ● Stop capture
          </button>
        )}
        <small id="storage">{mode()}</small>
        <button onClick={() => dispatch('theme')}>◐ Theme</button>
        <time>{time.toLocaleTimeString()}</time>
      </header>
      {pending &&
        (pending.review ? (
          <ProgramPermission {...pending} />
        ) : (
          <Permission {...pending} />
        ))}
      <main>
        <aside className={menu ? 'launcher floating' : 'launcher'}>
          <small>APPLICATIONS</small>
          {shippedStudio && bundles.get('local.builder') !== shippedStudio && (
            <button
              onClick={() =>
                launch({
                  title: 'App Studio',
                  bundle: shippedStudio,
                  preview: true,
                })
              }
            >
              Bundled App Studio
            </button>
          )}
          {listed.map((a, i) => (
            <button key={i} onClick={() => launch(a)} title={a.description}>
              <Icon name={a.title} />
              {a.title}
            </button>
          ))}
        </aside>
        {!wins.some((w) => !w.hidden) && <Home apps={listed} launch={launch} />}
        {wins.map((w, i) => (
          <Window key={w.id} w={w} z={i} />
        ))}
        {error && (
          <button className="alert" onClick={() => warn('')}>
            {error}
          </button>
        )}
      </main>
      <footer>
        <small>TASKS / {wins.length}</small>
        {wins.map((w) => (
          <button
            key={w.id}
            className={!w.hidden && wins.at(-1) === w ? 'primary' : ''}
            onClick={() => manager.focus(w.id)?.catch(problem)}
          >
            {w.title}
          </button>
        ))}
        <i />
        <small>{broker.outstanding} pending</small>
      </footer>
    </div>
  )
}
function start() {
  createRoot(document.getElementById('desktop')!).render(
    <Provider store={store}>
      <Desktop />
    </Provider>,
  )
}
async function loadPackages() {
  const start = performance.now()
  const catalog = JSON.parse(await source('catalog'))
  initializeImages(catalog.compilerId)
  for (const { title, bundle, tool, headers } of catalog.packages) {
    register(bundle)
    bindImages(bundle, headers)
    if (title === 'App Studio') shippedStudio = bundle
    if (tool) desktopTools.add(bundle)
    shipped.add(bundle)
  }
  bootCosts.catalogMs = performance.now() - start
  bootCosts.verified = 0
  const checking = performance.now()
  for (const b of installed()) {
    try {
      register(await checkPackage(b))
      bindImages(b)
      bootCosts.verified++
    } catch (e) {
      console.error(e)
    }
  }
  bootCosts.verificationMs = performance.now() - checking
  sweepImages()
}
mount()
  .then(loadPackages)
  .then(() => {
    const pictures = apps().find(
      (a) => a.bundle.manifest.id === 'local.pictures',
    )
    if (pictures && shipped.has(pictures.bundle)) return open(pictures)
  })
  .catch(console.error)
  .finally(start)
