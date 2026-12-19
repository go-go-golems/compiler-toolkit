import { broker, service, expose } from './runtime'
import { bindImages, executableKey, prepareWasm, resolveMount } from './wasm'
import { startProgram } from './ReactSession'
import { startProcess } from './process'
import { capture } from './capture'
import { requireThat as check } from '../os/kernel'

export function desktop({
  active,
  resolve,
  apps,
  install,
  allocate,
  dispatch,
  windows,
  release,
  inspect,
  focusId,
}) {
  const shell = broker.owner('Desktop')
  const pending = new Map<number, any>()
  let desktopGrant, uiGrant, registryGrant
  const entry = (id) => {
    const w = active.get(id)
    check(w, 'Window closed')
    return w
  }
  service('registry', {
    async install({ bundle }) {
      const generation = await install(bundle)
      return { id: bundle.manifest.id, generation }
    },
    programs: ({ dialect }) => {
      check(
        dialect === 'brush/1' || dialect === 'pipe/1',
        'Expected a brush or pipeline',
      )
      return apps().flatMap(
        (a) => a.bundle?.programs.filter((p) => p.dialect === dialect) ?? [],
      )
    },
    list: () => apps().map((a) => ({ id: key(a), title: a.title })),
    async launch({ appId, input, directory, generation, preview }, c) {
      // Only the shell has this grant. A reviewed preview bypasses installation.
      const app = preview
        ? { bundle: preview, title: preview.manifest.title }
        : resolve(appId)
      check(app, 'Application unavailable')
      check(app.generation === generation, 'Package changed. Launch it again.')
      if (preview) bindImages(app.bundle, 'preview')
      const service = app.bundle.manifest.service
      const ready = service
        ? await prepareWasm(
            app.bundle.programs.find((p) => p.name === service.program).wire,
            c,
          )
        : undefined
      c.signal.throwIfAborted()
      if (service && !preview)
        check(
          resolve(appId)?.bundle === app.bundle,
          'Package changed. Launch it again.',
        )
      const proc = allocate(app, input, directory, ready)
      const owner = proc.api.owner.id
      pending.set(owner, proc)
      const ids: number[] = []
      try {
        for (const model of app.bundle.models) {
          const r = await broker.send(
            desktopGrant,
            'openWindow',
            { owner, window: model.window },
            c,
          )
          ids.push(r.id)
        }
        return { owner, windows: ids }
      } catch (e) {
        for (const id of ids) release(id, true)
        proc.api.close()
        throw e
      } finally {
        pending.delete(owner)
      }
    },
  })
  service('desktop', {
    async openWindow({ owner, window }, c) {
      const proc = pending.get(owner)
      check(proc, 'No launch in progress')
      const model = proc.app.bundle.models.find((m) => m.window === window)
      check(model, 'Undeclared window')
      const spec = proc.create(model)
      const w = entry(spec.id)
      try {
        const view = w.app.bundle.programs.find((p) => p.name === model.view)
        const js = view.dialect === 'ctk-js/1'
        if (!js)
          w.event = broker.grant(
            proc.api.owner,
            proc.app.bundle.manifest.id,
            'ui',
            ['event'],
          )
        await broker.send(
          uiGrant,
          'mount',
          {
            id: spec.id,
            program: model.view,
            ...(js ? { executableKey: executableKey(view.wire) } : {}),
          },
          c,
        )
        c.signal.throwIfAborted()
        dispatch('open', spec)
        w.visible = true
        return {
          id: spec.id,
          title: spec.title,
          renderer: w.renderer,
        }
      } catch (e) {
        release(spec.id, true)
        throw e
      }
    },
    focus: ({ id }) => {
      entry(id)
      dispatch('focus', id)
      return { id }
    },
    minimize: ({ id }) => {
      entry(id)
      dispatch('change', { id, hidden: true })
      return { id }
    },
    maximize: ({ id, max }) => {
      entry(id)
      dispatch('change', { id, max })
      return { id, max }
    },
    setBounds: ({ id, x, y }) => {
      entry(id)
      dispatch('change', { id, x, y })
      return { id, x, y }
    },
    close: async ({ id }) => {
      await release(id)
      return { closed: !active.has(id) }
    },
  })
  service('ui', {
    list: windows,
    inspect,
    mount: async ({ id, program, executableKey }, c) => {
      check(c.grantId === uiGrant.id, 'Mount requires the window manager')
      const w = entry(id)
      check(!w.session && w.model?.view === program, 'Invalid mount')
      const bundle = w.app.bundle
      const bound = bundle.programs.find((p) => p.name === program)
      if (bound.dialect === 'ctk-js/1') {
        const ready = await resolveMount(bound.wire, executableKey, c)
        check(entry(id) === w && !w.session, 'Invalid mount')
        w.session = startProgram({
          ready,
          executable: bound,
          bundle,
          input: w.ctx.input,
          directory: w.ctx.directory,
          lifecycle: w.ctx,
          api: w.api,
          changed: (asyncRevision) => {
            if (w.visible) dispatch('change', { id, asyncRevision })
          },
        })
      } else
        w.session = await startProcess(
          { bundle, model: w.model, input: w.ctx.input },
          w.api,
          (value) => {
            w.commit = value
            w.revision = value.revision
            if (w.visible) dispatch('change', { id, revision: value.revision })
          },
          c.signal,
        )
      w.mountRequest = c.request
      capture.mount(c.request, id, w.api.owner.id, bundle, program)
      return { id, program, renderer: w.renderer, revision: w.revision ?? 0 }
    },
    async event({ id, ...data }, c) {
      const w = entry(id)
      check(w.api.owner === c.owner && w.session, 'Window outside grant')
      const revision = await w.session.event(data, c)
      return {
        id,
        revision,
        handler: w.commit.transition.handler,
        state: w.commit.state,
      }
    },
  })
  expose('registry', 'programs')
  expose('ui', 'list', 'inspect')
  function key(a) {
    return a.bundle.manifest.id
  }
  registryGrant = broker.grant(shell, 'launcher', 'registry', [
    'list',
    'launch',
    'install',
  ])
  desktopGrant = broker.grant(shell, 'desktop shell', 'desktop', [
    'openWindow',
    'focus',
    'minimize',
    'maximize',
    'setBounds',
    'close',
  ])
  uiGrant = broker.grant(shell, 'window manager', 'ui', ['mount'])
  const control = (method, id, extra = {}) =>
    broker.send(desktopGrant, method, { id, ...extra })
  return {
    key,
    install: (bundle) => broker.send(registryGrant, 'install', { bundle }),
    open: (app, input?, directory?) =>
      broker.send(registryGrant, 'launch', {
        appId: key(app),
        ...(app.preview ? { preview: app.bundle } : {}),
        generation: app.generation,
        input,
        directory,
      }),
    event: (id, data) => broker.send(entry(id).event, 'event', { id, ...data }),
    focus: (id) => (focusId() === id ? undefined : control('focus', id)),
    control,
  }
}
