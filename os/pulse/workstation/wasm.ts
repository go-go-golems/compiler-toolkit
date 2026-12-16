import { policy, type Context } from '../os/kernel'
import { call, spawn, source } from '../os/host'
import { prepareModules } from '@go-go-golems/ctk-js/browser'
import { decode, decodeModules, type Executable } from '../bytecode'
import type { Image, CompilerTrace } from '../ctk-js-wasm/abi'
import {
  identity,
  artifact,
  materialize,
  type Artifact,
} from '../ctk-js-wasm/artifact'
import { readImage, saveImage, pruneImages, clearImages } from './image-store'
import { unpack } from '@go-go-golems/ctk-workbench'
import { blobText } from '@go-go-golems/ctk-workbench/page'

type Entry = { id: ReturnType<typeof identity>; job?: Promise<Prepared> }
type Binding = {
  debug: boolean
  header?: Artifact['header']
  slot?: string
  entry?: Entry
}
// The checked wire owns its binding. The digest index shares code between
// equal packages but cannot keep old installs or discarded previews alive.
const registry = new Map<string, WeakRef<Entry>>()
let compilerId: string
let bindings = new WeakMap<Executable, Binding>()
const installed = new Map<string, Executable>()
let epoch = 0
export function initializeImages(id: string) {
  compilerId = id
  bindings = new WeakMap()
  registry.clear()
  installed.clear()
}
export function bindImages(
  bundle,
  headers?: Record<string, Artifact['header']> | 'preview',
) {
  if (!headers) {
    for (const slot of installed.keys())
      if (JSON.parse(slot)[0] === bundle.manifest.id) installed.delete(slot)
  }
  for (const p of bundle.programs) {
    if (p.dialect !== 'ctk-js/1') continue
    const debug = bundle.manifest.debug === true
    if (headers === 'preview') bindings.set(p.wire, { debug })
    else if (headers) bindings.set(p.wire, { debug, header: headers[p.name] })
    else {
      const slot = JSON.stringify([bundle.manifest.id, p.name])
      installed.set(slot, p.wire)
      bindings.set(p.wire, { debug, slot })
    }
  }
}
function registered(wire: Executable): Entry {
  const binding = bindings.get(wire)
  if (!binding) throw Error('Unregistered executable')
  if (binding.entry) return binding.entry
  const id = identity(compilerId, wire, binding.debug)
  let entry = registry.get(id.key)?.deref()
  if (!entry) {
    for (const [key, ref] of registry) if (!ref.deref()) registry.delete(key)
    entry = { id }
    registry.set(id.key, new WeakRef(entry))
  }
  binding.entry = entry
  return entry
}

export function executableKey(wire: Executable) {
  return registered(wire).id.key
}

// A digest never grants access. Resolve only the wire selected by the window.
export function resolveMount(wire: Executable, key: unknown, c: Context) {
  if (executableKey(wire) !== key)
    throw Error('Executable differs from bound window')
  return prepareWasm(wire, c)
}

export function sweepImages() {
  void pruneImages(new Set(installed.keys())).catch(() => {})
}
export async function clearCache() {
  epoch++
  await clearImages()
  return {}
}

export function modulePlan(wire: Executable) {
  return wire.entry === undefined
    ? undefined
    : prepareModules(decodeModules(wire))
}

export type Prepared = {
  plan?: ReturnType<typeof modulePlan>
  image: Image
  code: WebAssembly.Module
  compileMs: number
  key: string
  source: 'embedded' | 'stored' | 'generated'
  shared: boolean
  lookupMs: number
  emitMs?: number
  nativeMs: number
}

async function compile(wire: Executable, fn?: string) {
  const worker = await spawn('hosted')
  try {
    // The compiler runs translation, lowering, optimization and emission
    // in a single RPC. A cold Inspector already exceeded one RPC timeout.
    // Allow one existing worker budget per phase, including tracing.
    const phases = 4
    return await call(
      worker,
      { program: decode(wire), fn },
      undefined,
      phases * policy.timeout,
    )
  } finally {
    worker.terminate()
  }
}

async function prepare(
  wire: Executable,
  id: Entry['id'],
  start: number,
): Promise<Prepared> {
  const { header, slot } = bindings.get(wire)!
  const generation = epoch
  const plan = modulePlan(wire)
  const reused = async (record: Artifact, source: Prepared['source']) => {
    const lookupMs = performance.now() - start
    const loaded = await materialize(id, record)
    return {
      ...loaded,
      plan,
      key: id.key,
      source,
      shared: false,
      lookupMs,
      compileMs: performance.now() - start,
    }
  }
  if (header) {
    try {
      const [bytes, descriptor] = await Promise.all([
        unpack(blobText(id.key)!),
        source('host-' + id.key),
      ])
      return await reused({ header, bytes, descriptor }, 'embedded')
    } catch (error) {
      console.warn('Rebuilding packaged Wasm', error)
    }
  }
  if (slot) {
    try {
      const saved = await readImage(slot)
      if (saved?.header.key === id.key) return await reused(saved, 'stored')
    } catch (error) {
      console.warn('Rebuilding installed Wasm', error)
    }
  }
  const before = performance.now()
  const image: Image = await compile(wire)
  const emitMs = performance.now() - before
  const record = artifact(id, image)
  const loaded = await materialize(id, record)
  if (slot && installed.get(slot) === wire && generation === epoch)
    await saveImage(slot, record).catch(() => {})
  return {
    ...loaded,
    plan,
    key: id.key,
    source: 'generated',
    shared: false,
    lookupMs: before - start,
    emitMs,
    compileMs: performance.now() - start,
  }
}

// Service Lab also prepares transient compiler output outside a package.
export async function prepareWasm(wire: Executable, context: Context) {
  const start = performance.now()
  if (!bindings.has(wire)) bindings.set(wire, { debug: false })
  const entry = registered(wire)
  const shared = !!entry.job
  entry.job ??= prepare(wire, entry.id, start).catch((error) => {
    entry.job = undefined
    throw error
  })
  const prepared = await waitForCompiler(entry.job, context)
  return { ...prepared, shared, waitMs: performance.now() - start }
}

const latest = new WeakMap<
  Executable,
  { fn: string; job: Promise<CompilerTrace> }
>()
export async function compilerTrace(
  wire: Executable,
  fn: string,
  context: Context,
) {
  let detail = latest.get(wire)
  if (detail?.fn !== fn) {
    const job: Promise<CompilerTrace> = compile(wire, fn).catch((error) => {
      if (latest.get(wire)?.job === job) latest.delete(wire)
      throw error
    })
    detail = { fn, job }
    latest.set(wire, detail)
  }
  const [trace, prepared] = await waitForCompiler(
    Promise.all([detail.job, bindings.get(wire)?.entry?.job]),
    context,
  )
  const original = prepared?.image.bytes
  if (
    original &&
    (original.length !== trace.bytes.length ||
      !original.every((v, i) => v === trace.bytes[i]))
  )
    throw Error('Traced module differs from prepared Wasm')
  return { ...trace, matched: !!original, compileMs: prepared?.compileMs }
}

async function waitForCompiler<T>(result: Promise<T>, context: Context) {
  // The worker RPC has its own watchdog. Keep its bounded compile time
  // separate from launch, which also links the instance and evaluates module roots.
  const release = context.holdDeadline?.()
  try {
    const ready = await result
    context.signal.throwIfAborted()
    return ready
  } finally {
    release?.()
  }
}
