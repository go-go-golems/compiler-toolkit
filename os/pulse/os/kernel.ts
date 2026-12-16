// Defaults from PatchOS v0.1 §4.5. Host objects never cross the IR boundary.
export const policy = {
  pending: 16,
  rate: 128,
  hops: 12,
  chain: 64,
  history: 2048,
  timeout: 5000,
  wire: 131072,
  steps: 64,
  work: 20000,
  seconds: 16,
  frames: 30,
  counters: 32,
  telemetry: 10,
}
export type Grant = {
  owner: Owner
  from: string
  to: string
  methods: string[]
  id: number
  parent?: Grant
  live: boolean
}
type Root = { id: number; left: number }
export type Context = {
  redacted?: boolean
  grantId?: number
  endpoint?: string
  handler?: string
  onRequest?: (request: number) => void
  holdDeadline?: () => () => void
  root: Root
  depth: number
  request: number
  signal: AbortSignal
  owner: Owner
}
type Owner = {
  id: number
  label?: string
  live: boolean
  queue: Job[]
  credit: number
  last: number
}
type Job = {
  from: string
  parentRequest?: number
  identity: { program: string; revision: number }
  grant: Grant
  ctx: Context
  method: string
  input: any
  end: (error?: string, result?: any) => void
  abort: AbortController
}
export type RecordRow = {
  redacted?: boolean
  revision: number
  program: string
  seq: number
  root: number
  request: number
  owner: number
  ownerLabel?: string
  parentRequest?: number
  from: string
  to: string
  method: string
  phase: string
  detail: string
}
type Endpoint = Record<
  string,
  { check: (data: any) => boolean; run: (data: any, c: Context) => unknown }
>
export const empty = (x: any) => x === null
export const fields = (x: any, names: string[]) =>
  !!x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  Object.keys(x).length === names.length &&
  names.every((k) => Object.hasOwn(x, k))
export function requireThat(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message)
}
export class Kernel {
  private serial = 0
  private seq = 0
  private scheduled = false
  private cursor = 0
  private pending = new Set<Job>()
  private endpoints = new Map<string, Endpoint>()
  owners: Owner[] = []
  grants: Grant[] = []
  events: RecordRow[] = []
  identify = (name: string) => ({ program: '', revision: 0 })
  trace?: (row: RecordRow, value: any, handler: string) => void
  observe = (row: RecordRow) => {}
  redact = (_to: string, _method: string, _input: unknown) => false
  owner(label?: string) {
    requireThat(this.owners.length < 8, 'Owner limit')
    const owner: Owner = {
      id: ++this.serial,
      label,
      live: true,
      credit: policy.rate,
      last: performance.now(),
      queue: [],
    }
    this.owners.push(owner)
    return owner
  }
  available(name: string) {
    return this.endpoints.has(name)
  }
  retire(name: string) {
    for (const g of this.grants) if (g.to === name && g.live) this.revoke(g)
    this.endpoints.delete(name)
  }
  endpoint(name: string, methods: Endpoint) {
    requireThat(!this.endpoints.has(name), 'Duplicate service')
    this.endpoints.set(name, methods)
  }
  grant(
    owner: Owner,
    from: string,
    to: string,
    methods: string[],
    parent?: Grant,
  ) {
    requireThat(
      this.owners.includes(owner) &&
        owner.live &&
        methods.every((k) => Object.hasOwn(this.endpoints.get(to) ?? {}, k)),
      'Invalid provision',
    )
    if (parent)
      requireThat(
        this.valid(parent) &&
          parent.owner === owner &&
          parent.to === to &&
          methods.every((m) => parent.methods.includes(m)),
        'Cannot amplify grant',
      )
    const g = {
      owner,
      from,
      to,
      methods: [...methods],
      id: ++this.serial,
      parent,
      live: true,
    }
    this.grants.push(g)
    return g
  }
  valid(g: Grant): boolean {
    return (
      this.grants.includes(g) &&
      g.live &&
      g.owner.live &&
      (!g.parent || this.valid(g.parent))
    )
  }
  private record(j: Job, phase: string, detail = '', result?: unknown) {
    const { ctx, grant: g, method } = j
    const row = {
      ...j.identity,
      seq: ++this.seq,
      owner: g.owner.id,
      ownerLabel: g.owner.label,
      parentRequest: j.parentRequest,
      root: ctx.root.id,
      request: ctx.request,
      from: j.from,
      to: g.to,
      method,
      phase,
      redacted: ctx.redacted,
      detail: ctx.redacted ? '' : detail.slice(0, 180),
    }
    this.events.push(row)
    if (this.events.length > policy.history) this.events.shift()
    this.observe({ ...row })
    if (this.trace && phase !== 'queued') {
      try {
        this.trace(
          row,
          phase === 'dispatch' ? j.input : phase === 'denied' ? detail : result,
          ctx.handler ?? '',
        )
      } catch {
        /* A diagnostic must not interrupt a reply. */
      }
    }
  }
  onRevoke = (_g: Grant) => {}
  revoke(g: Grant) {
    g.live = false
    this.onRevoke(g)
    for (const j of this.pending) if (!this.valid(j.grant)) j.end('Revoked')
  }
  destroy(o: Owner) {
    o.live = false
    for (const g of this.grants) if (g.owner === o) this.revoke(g)
    this.owners = this.owners.filter((x) => x !== o)
    this.grants = this.grants.filter((g) => g.owner !== o)
    o.queue = []
  }
  get outstanding() {
    return this.pending.size
  }
  canSubmit(owner: Owner, count: number, parent?: Context) {
    const now = performance.now()
    owner.credit = Math.min(
      policy.rate,
      owner.credit + ((now - owner.last) * policy.rate) / 1000,
    )
    owner.last = now
    return (
      owner.live &&
      owner.credit >= count &&
      [...this.pending].filter((j) => j.ctx.owner === owner).length + count <=
        policy.pending &&
      (!parent ||
        (!parent.signal.aborted &&
          parent.owner === owner &&
          parent.root.left >= count &&
          parent.depth < policy.hops))
    )
  }
  send(g: Grant, method: string, input: any, parent?: Context): Promise<any> {
    return new Promise((resolve, reject) => {
      requireThat(this.grants.includes(g), 'Unknown grant')
      const owner = g.owner,
        abort = new AbortController()
      const ctx: Context = {
        redacted: parent?.redacted || this.redact(g.to, method, input),
        grantId: g.id,
        endpoint: g.to,
        owner,
        request: ++this.serial,
        handler: parent?.handler,
        root: parent?.root ?? { id: ++this.serial, left: policy.chain },
        depth: (parent?.depth ?? 0) + 1,
        signal: abort.signal,
      }
      parent?.onRequest?.(ctx.request)
      let timer: any,
        finished = false
      const job: Job = {
        // Delegation changes the sender while the grant still charges its owner.
        from: parent?.endpoint ?? g.from,
        parentRequest: parent?.request || undefined,
        identity: this.identify(g.to),
        grant: g,
        method,
        ctx,
        abort,
        input: null,
        end: (error, result) => {
          if (finished) return
          finished = true
          clearTimeout(timer)
          this.pending.delete(job)
          const i = owner.queue.indexOf(job)
          if (i >= 0) owner.queue.splice(i, 1)
          parent?.signal.removeEventListener('abort', cancel)
          this.record(job, error ? 'denied' : 'reply', error, result)
          if (error) {
            abort.abort()
            reject(Error(error))
          } else resolve(result)
        },
      }
      const cancel = () => job.end('Cancelled')
      if (
        !this.valid(g) ||
        !g.methods.includes(method) ||
        (parent && (parent.owner !== owner || parent.signal.aborted))
      )
        return job.end('Authority denied')
      if (ctx.depth > policy.hops || --ctx.root.left < 0)
        return job.end('Causal budget')
      const now = performance.now()
      owner.credit = Math.min(
        policy.rate,
        owner.credit + ((now - owner.last) * policy.rate) / 1000,
      )
      owner.last = now
      const urgent = ['Stop', 'Cancel', 'stop', 'cancel'].includes(method)
      if (
        [...this.pending].filter((j) => j.ctx.owner === owner).length >=
          policy.pending + (urgent ? 2 : 0) ||
        (!urgent && owner.credit < 1)
      )
        return job.end('Busy')
      if (!urgent) owner.credit--
      job.input = structuredClone(input)
      this.record(job, 'queued')
      this.pending.add(job)
      parent?.signal.addEventListener('abort', cancel, { once: true })
      // A cooperative debugger can pause this request and its waiting callers.
      // Only host contexts can hold a deadline, never message payloads.
      let left = policy.timeout,
        started = performance.now(),
        holds = 0
      const arm = () => {
        started = performance.now()
        timer = setTimeout(() => job.end('Request timeout'), left)
      }
      ctx.holdDeadline = () => {
        if (finished) return () => {}
        const releaseParent = parent?.holdDeadline?.()
        if (++holds === 1) {
          clearTimeout(timer)
          left -= performance.now() - started
        }
        return () => {
          releaseParent?.()
          if (!--holds && !finished) arm()
        }
      }
      arm()
      owner.queue.push(job)
      this.schedule()
    })
  }
  private schedule() {
    if (this.scheduled) return
    this.scheduled = true
    setTimeout(() => {
      this.scheduled = false
      for (let count = 0; count < this.owners.length; count++) {
        const owner = this.owners[this.cursor++ % this.owners.length]
        const job = owner.queue.shift()
        if (!job) continue
        const { grant: g, method, input, ctx, end } = job
        if (!this.valid(g)) {
          end('Revoked')
          continue
        }
        try {
          const op = this.endpoints.get(g.to)![method]
          requireThat(op.check(input), 'Invalid ' + method + ' payload')
          job.identity = this.identify(g.to)
          this.record(job, 'dispatch')
          Promise.resolve(op.run(input, ctx)).then(
            (value) => end(undefined, value),
            (e) => end(String(e)),
          )
        } catch (e) {
          end(String(e))
        }
      }
      if (this.owners.some((o) => o.queue.length)) this.schedule()
    }, 0)
  }
}
