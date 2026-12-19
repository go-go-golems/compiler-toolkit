import { linkHosted } from '../ctk-js-wasm/session'
import type { Prepared } from './wasm'
import { serviceClient } from './service-client'
import { Explorer } from './Explorer'
import { profileSession } from './profiling'
import { debuggerFor } from './debug'
import React from 'react'
import { Listing, Graph, linkedRows, Why } from '../Trace'
import { Editor } from '../Editor'
import { dump, yamlMode, originsOf } from './apps/Data'
import { isProgram } from './apps/listings'
import { parse } from 'yaml'
import { changes } from './capture'
import { filter } from '../os/score'
import { summarize } from './workflow'
import {
  ModuleSession,
  type Activation,
  type AsyncEvent,
} from '@go-go-golems/ctk-js/browser'
import { policy, requireThat as check } from '../os/kernel'
import { translated } from './trace-service'
import { listen, newTurn, size } from './runtime'
import { Scope } from './Scope'
import { attachCanvas } from './graphics'
import { packageBytes } from './sdk'
import { Code, PackageData, SourceEditor } from './apps/Data'
import { useFiles, association, Preview, TextEditor } from './apps/Widgets'

type Activity = Omit<AsyncEvent, 'phase'> & {
  phase: AsyncEvent['phase'] | 'call'
  service?: string
  method?: string
  request?: number
  activeMs?: number
  waitingMs?: number
}

export type ActivationEvent = Activity & {
  root: number
  sequence: number
  ms: number
}

// This is trusted code in the desktop's React realm. The host globals do
// not sandbox JavaScript. No package receives the broker or a grant object.
export function startProgram({
  ready,
  executable,
  bundle,
  input,
  directory = 'root',
  lifecycle = {} as { canClose?: () => boolean; discard?: () => Promise<void> },
  api,
  changed = undefined as ((revision: number) => void) | undefined,
}) {
  let Component: React.ComponentType<any> | undefined
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const globals = {
    __patchTrace: {
      get enabled() {
        return live() && !!debuggerFor(api.owner.id)
      },
      hit(info, values) {
        const active = runtime.currentAsync()
        const turn = (active && running.get(active.id)) ?? inbound
        return debuggerFor(api.owner.id)?.hit(info, values, turn, active)
      },
    },
    React,
    JSON,
    Math,
    AbortController,
    console: { error: console.error },
    Date,
    URL,
    encodeURIComponent,
    crypto: { randomUUID: () => crypto.randomUUID() },
    setTimeout(callback, delay, ...args) {
      check(live(), 'Window closed')
      check(typeof callback === 'function', 'Expected timer callback')
      check(timers.size < policy.pending, 'Too many pending timers')
      const timer = setTimeout(() => {
        timers.delete(timer)
        if (live()) callback(...args)
      }, delay)
      timers.add(timer)
      return timer
    },
    clearTimeout(timer) {
      if (timers.delete(timer)) clearTimeout(timer)
    },
    Number,
    String,
    Boolean,
    Object,
    Array,
    Promise,
    Error,
    TypeError,
    ReferenceError,
    RangeError,
    Symbol,
    Reflect,
    WeakMap,
    WeakSet,
    Map,
    Set,
    publish(fn) {
      check(
        !Component && typeof fn === 'function',
        'Publish one React component',
      )
      Component = fn
    },
  }
  const { wire } = executable
  const { image, code, compileMs, plan }: Prepared = ready
  const linkStart = performance.now()
  const wasm = linkHosted(image, globals, code)
  const { runtime } = wasm
  runtime.fuel = policy.work
  const setupStart = performance.now()
  const modules = plan
    ? new ModuleSession(
        { plan, runtime },
        {
          libraries: {
            react: { ...React, default: React },
            'patchos/ui': {
              Code,
              Explorer,
              Listing,
              Graph,
              linkedRows,
              Why,
              Editor,
              dump,
              yamlMode,
              originsOf,
              isProgram,
              parse,
              changes,
              filter,
              summarize,
              PackageData,
              SourceEditor,
              useFiles,
              association,
              Preview,
              TextEditor,
            },
          },
        },
      )
    : undefined
  const preparation = {
    key: ready.key,
    source: ready.source,
    shared: ready.shared,
    bytes: image.bytes.length,
    lookupMs: ready.shared ? undefined : ready.lookupMs,
    emitMs: ready.shared ? undefined : ready.emitMs,
    nativeMs: ready.shared ? undefined : ready.nativeMs,
    setupMs: performance.now() - setupStart,
    linkMs: setupStart - linkStart,
    waitMs: ready.waitMs,
  }
  const profile = profileSession(wasm, () => translated(wire))

  const controller = new AbortController()
  const { signal } = controller
  const subscriptions = new Set<() => void>()
  const live = () => api.owner.live && !signal.aborted
  const started = performance.now()
  const history: ActivationEvent[] = []
  let sequence = 0,
    bytes = 2,
    frame: number | undefined
  function record(event: Activity, root: number) {
    const row = {
      ...event,
      root,
      sequence: ++sequence,
      ms: performance.now() - started,
    }
    debuggerFor(api.owner.id)?.event(row)
    history.push(row)
    // Charge the row and its separator against one program's diagnostic budget.
    bytes += size(row) + 1
    while (history.length > policy.history || bytes > policy.wire)
      bytes -= size(history.shift()) + 1
    if (changed && frame === undefined)
      frame = requestAnimationFrame(() => {
        frame = undefined
        if (live()) changed(sequence)
      })
  }

  // The parent is still running at enter. Save its turn for the child before
  // the parent's body can leave. A discarded suspended iterator must not keep
  // an entry alive in the window for the rest of the session.
  type Turn = ReturnType<typeof newTurn>
  let inbound: Turn | undefined
  const running = new Map<number, Turn>()
  let paused = new WeakMap<Activation, Turn>()
  const spans = new WeakMap<
    Activation,
    { at: number; activeMs: number; waitingMs: number }
  >()
  runtime.onAsync = (event) => {
    if (!live()) return
    const { id, parent, phase } = event
    const current = runtime.currentAsync()
    const inherited =
      phase === 'enter' && parent !== undefined
        ? running.get(parent)
        : phase === 'resume' && current
          ? paused.get(current)
          : running.get(id)
    // Linked module roots first appear at resume, after declaration setup.
    const turn = inherited ?? inbound ?? newTurn(api.owner, signal)
    if (phase === 'enter' || phase === 'resume') running.set(id, turn)
    else {
      running.delete(id)
      if (phase === 'suspend' && current) paused.set(current, turn)
      if (phase === 'leave' && current) paused.delete(current)
    }
    // Per activation, inclusive of nested calls. Suspension includes scheduling
    // and time paused in a debugger. This is wall time, not CPU utilization.
    const now = performance.now()
    const span = (current && spans.get(current)) || {
      at: now,
      activeMs: 0,
      waitingMs: 0,
    }
    if (phase === 'resume') span.waitingMs += now - span.at
    if (phase === 'suspend' || phase === 'leave') span.activeMs += now - span.at
    span.at = now
    if (current) spans.set(current, span)
    record(
      {
        ...event,
        activeMs: span.activeMs,
        waitingMs: span.waitingMs,
        request: turn.request || undefined,
      },
      turn.root.id,
    )
  }
  const close = () => {
    if (signal.aborted) return
    profile.stop()
    runtime.onAsync = undefined
    if (frame !== undefined) cancelAnimationFrame(frame)
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
    running.clear()
    paused = new WeakMap()
    history.length = 0
    controller.abort()
    for (const stop of subscriptions) stop()
    wasm.close()
    api.cleanup.delete(close)
  }

  const provided = bundle.manifest.service
  let entry
  try {
    if (modules) {
      entry = modules.run()
      if (provided)
        for (const method of provided.methods)
          check(
            Object.hasOwn(entry, method) && typeof entry[method] === 'function',
            'Missing service export ' + method,
          )
      if (!provided && !Component && entry.default !== undefined)
        globals.publish(entry.default)
    } else runtime.main()
    if (!provided && !Component)
      throw Error('Publish a React component or export it as default')
  } catch (error) {
    close()
    throw error
  }

  async function call(alias, method, args = {}) {
    check(live(), 'Window closed')
    check(
      typeof alias === 'string' && typeof method === 'string',
      'Expected service and method names',
    )
    const current = runtime.currentAsync()
    const turn =
      (current && running.get(current.id)) ??
      inbound ??
      newTurn(api.owner, signal)
    return api.send(alias, method, args, {
      ...turn,
      handler: current?.fn ?? executable.name,
      onRequest: (request) => {
        profile.record(alias + '.' + method, request)
        record(
          {
            ...(current ?? { id: 0, fn: executable.name }),
            phase: 'call',
            service: alias,
            method,
            request,
          },
          turn.root.id,
        )
      },
    })
  }
  function watch(alias, method, notify) {
    check(live(), 'Window closed')
    let cancelled = false,
      stop: (() => void) | undefined
    function cancel() {
      cancelled = true
      subscriptions.delete(cancel)
      stop?.()
    }
    subscriptions.add(cancel)
    call(alias, method)
      .then((handle) => {
        if (!cancelled && live())
          stop = listen(api.owner.id, handle, notify, () =>
            subscriptions.delete(cancel),
          )
      })
      .catch((e) => {
        subscriptions.delete(cancel)
        if (!cancelled && live()) api.fault(String(e))
      })
    return cancel
  }
  function program(name) {
    const resource = bundle.programs.find((p) => p.name === name)
    check(resource, 'Unknown program ' + name)
    return structuredClone(resource)
  }
  const os = {
    ...serviceClient(call),
    packageBytes,
    owner: api.owner.id,
    directory,
    Canvas(props: React.CanvasHTMLAttributes<HTMLCanvasElement>) {
      const target = React.useRef<HTMLCanvasElement>(null)
      React.useLayoutEffect(() => {
        check(
          api.grant('graphics', 'open').to === 'graphics',
          'Expected a graphics grant',
        )
        return attachCanvas(api.owner.id, target.current!)
      }, [])
      return <canvas {...props} ref={target} width={960} height={600} />
    },
    onFrame(fn) {
      check(live(), 'Window closed')
      const cancel = () => {
        cancelAnimationFrame(id)
        subscriptions.delete(cancel)
      }
      const id = requestAnimationFrame((time) => {
        subscriptions.delete(cancel)
        if (live()) fn(time)
      })
      subscriptions.add(cancel)
      return cancel
    },
    useCloseGuard({ dirty, saving, discard }) {
      React.useLayoutEffect(() => {
        lifecycle.canClose = () =>
          !saving && (!dirty || confirm('Discard unsaved edits?'))
        if (discard) lifecycle.discard = () => discard()
        return () => {
          delete lifecycle.canClose
          delete lifecycle.discard
        }
      }, [dirty, saving, discard])
    },
    call,
    watch,
    program,
    Scope({ name, service }: { name?: string; service?: string }) {
      const frame = React.useMemo(
        () => (name ? program(name) : undefined),
        [name],
      )
      const endpoint = service ? api.grant(service, 'scope').to : 'synth'
      return <Scope owner={api.owner.id} service={endpoint} program={frame} />
    },
  }
  const element = Component
    ? React.createElement(Component, { os, input })
    : null
  api.cleanup.add(close)
  // Create listings lazily. The IR and live closures stay in the session.
  let ir
  return {
    element,
    engine: 'WebAssembly',
    wasm,
    preparation,
    profile,
    executable,
    activity: () => history.slice(),
    invoke(method, args, context) {
      check(
        live() && provided?.methods.includes(method),
        'Unknown service export',
      )
      // Charge the new owner, preserving caller cancellation, parent and causal budget.
      inbound = { ...context, owner: api.owner }
      try {
        return entry[method](args, { call })
      } finally {
        inbound = undefined
      }
    },
    close,
    version: () => sequence,
    count: () =>
      Array.from(wasm.stats.values()).reduce((a, b) => a + b.calls, 0),
    inspect() {
      const module = profile.original
      ir ??= {
        format: 'ctk-ign/1',
        functions: module.fns.map((fn) => ({
          name: fn.name,
          params: fn.params.map((v) => v.ref),
          blocks: fn.blocks.map((b) => ({
            name: b.name,
            lines: b.values().map((v) => ({
              text: String(v),
              origin: v.loc,
              id: v.id,
              inputs: v.args.map((arg) => arg.id),
              closure: v.kind === 'closure' ? v.attrs.target : undefined,
              binding:
                v.kind === 'ctx_get'
                  ? v.uses.find((use) => use.kind === 'throw_if_hole')?.attrs
                      .key
                  : undefined,
            })),
          })),
        })),
      }
      return {
        ign: ir,
        wasm: {
          ...preparation,
          imports: image.imports,
          functions: image.functions,
          integers: image.integers,
          compileMs,
        },
        activations: history.slice(),
        calls: module.fns.map((fn) => ({
          name: fn.name,
          ...wasm.stats.get(fn.name)!,
          instructions: fn.size,
        })),
      }
    },
  }
}
