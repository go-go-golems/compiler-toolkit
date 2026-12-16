import React from 'react'
import type { HostRuntime } from '@go-go-golems/ctk-js/browser'
import { policy } from '../os/kernel'
import type { HostedSession } from '../ctk-js-wasm/session'
import { size } from './runtime'

type Sample = { name: string; hits: number[]; calls: number; ms: number }
type Event = {
  fn: string
  phase: string
  ms: number
  site?: number
  request?: number
}
export function profileSession(
  wasm: HostedSession,
  original: () => HostRuntime['module'],
) {
  const { runtime } = wasm
  const setters = new WeakSet<Function>()
  let active = false
  let samples = new Map<string, Sample>()
  let events: Event[] = []
  let bytes = 0,
    started = 0
  let frame: { sample: Sample; site?: number } | undefined
  function record(phase: string, request?: number) {
    if (!frame) return
    const row = {
      fn: frame.sample.name,
      phase,
      ms: performance.now() - started,
      site: frame.site,
      request,
    }
    bytes += size(row) + 1
    events.push(row)
    while (bytes > policy.wire || events.length > policy.history)
      bytes -= size(events.shift()) + 1
  }
  // Learn the identity of React setters at mount, before recording is enabled.
  // Never replace the setter, read a state value or retain its arguments.
  const call = runtime.call.bind(runtime)
  runtime.call = (callee, receiver, args) => {
    if (active && typeof callee === 'function' && setters.has(callee))
      record('setState')
    const result = call(callee, receiver, args)
    if (callee === React.useState) {
      setters.add((result as any[])[1])
      if (active) record('useState')
    }
    return result
  }

  function start(dispose: () => void) {
    const next = new Map<string, Sample>()
    for (const fn of wasm.image.host.functions) {
      next.set(fn.name, {
        name: fn.name,
        hits: Array(fn.count).fill(0),
        calls: 0,
        ms: 0,
      })
    }
    wasm.hooks.observer = {
      enter(name) {
        const parent = frame,
          sample = next.get(name)!
        frame = { sample }
        sample.calls++
        const at = performance.now()
        record('enter')
        return () => {
          sample.ms += performance.now() - at
          frame = parent
        }
      },
      step(site) {
        if (!frame) return
        frame.site = site
        frame.sample.hits[site]++
      },
    }
    samples = next
    events = []
    bytes = 2
    started = performance.now()
    release = dispose
    active = true
  }

  let release: (() => void) | undefined
  function stop() {
    release?.()
    release = undefined
    active = false
    wasm.hooks.observer = undefined
  }
  function read(name: string) {
    return {
      active,
      events,
      sites: samples.get(name)?.hits,
      functions: Array.from(samples.values(), ({ name, calls, hits, ms }) => ({
        name,
        calls,
        ms,
        work: hits.reduce((a, b) => a + b, 0),
      }))
        .filter((x) => x.calls)
        .sort((a, b) => b.work - a.work),
    }
  }
  return {
    get original() {
      return original()
    },
    read,
    start,
    stop,
    record,
  }
}
