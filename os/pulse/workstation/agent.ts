import { requireThat as check, type Context, type Grant } from '../os/kernel'
import { broker, dispose, expose, service, stream } from './runtime'
import { awaitRemote, capability, limits, signIn } from './slop'

export type AgentToolContext = {
  callId: string
  signal: AbortSignal
  ctx: Context
  attachment: any
  setProposal(value: unknown): void
}
export type AgentProfile = {
  system: string
  tool?: { name: 'eval'; description: string; inputSchema: object }
  run?(input: { code: string }, env: AgentToolContext): Promise<unknown>
}

type Step = {
  callId: string
  code: string
  requests: number[]
  ms: number
  result?: string
  error?: string
}
type Snapshot = {
  key: string
  history?: { role: string; text: string }[]
  turn?: number
  running: boolean
  phase:
    | 'idle'
    | 'sending'
    | 'awaitingApproval'
    | 'executing'
    | 'done'
    | 'error'
    | 'stopped'
  text: string
  steps: Step[]
  pending?: { callId: string; code: string; name: 'eval' }
  proposal?: unknown
  error?: string
  truncated?: boolean
}
type Turn = {
  ctx: Context
  cancel: AbortController
  signal: AbortSignal
  attachment: any
  proposal?: unknown
  decide?: (allow: boolean) => void
}
type Session = {
  key: string
  sdk?: any
  off?: () => void
  turn?: Turn
}
type Client = {
  grant: Grant
  listeners: Set<(snapshot: Snapshot) => void>
  snapshot: Snapshot
  session?: Session
  dispose(): void
}

const idle = (key = '', running = false): Snapshot => ({
  key,
  running,
  phase: 'idle',
  text: '',
  steps: [],
})
function publish(client: Client, next: Snapshot) {
  client.snapshot = next
  for (const notify of client.listeners) {
    try {
      notify(structuredClone(next))
    } catch {
      /* A view cannot interrupt a send. */
    }
  }
}

function detach(client: Client) {
  const selected = client.session
  client.session = undefined
  selected?.turn?.cancel.abort()
  selected?.off?.()
  selected?.sdk?.close()
  publish(client, idle())
}

// Slop responses may include raw provider messages and prompt fragments.
async function remote<T>(
  operation: () => Promise<T>,
  fallback: string,
): Promise<T> {
  try {
    return await operation()
  } catch (e: any) {
    switch (e?.code) {
      case 'cancelled':
        throw Error('Stopped')
      case 'run_active':
        throw Error('This thread is running in another window')
      case 'quota_exceeded':
        throw Error('Model budget exhausted')
      case 'permission_denied':
        throw Error('Model access denied')
      default:
        throw Error(fallback)
    }
  }
}
async function history(sdk) {
  const rows = await remote<any[]>(
    () => sdk.history(),
    'Could not load conversation',
  )
  return rows
    .filter((m) => ['user', 'assistant', 'error'].includes(m.role))
    .map(({ role, text }) => ({
      role,
      text: role === 'error' ? 'A previous answer failed.' : text,
    }))
}

// Slop calls on() for remote runs too. Do not make those runs locally stoppable.
function observe(client: Client, session: Session, name: string) {
  if (client.session !== session || session.turn) return
  if (name === 'ChatRunStarted') publish(client, idle(session.key, true))
  if (!['ChatRunFinished', 'ChatRunFailed', 'ChatRunStopped'].includes(name))
    return
  const state = client.snapshot
  const update = (extra) => {
    if (client.session === session && client.snapshot === state)
      publish(client, { ...idle(session.key), ...extra })
  }
  history(session.sdk).then(
    (rows) => update({ history: rows }),
    () => update({ error: 'Refresh the thread to reload history' }),
  )
}

async function execute(
  client: Client,
  session: Session,
  profile: AgentProfile,
  { code },
  { signal: deadline, callId },
) {
  const turn = session.turn
  check(
    turn && client.session === session && profile.run,
    'No active coding turn',
  )
  check(typeof code === 'string' && code.trim(), 'Expected JavaScript code')
  const signal = AbortSignal.any([turn.signal, deadline])
  const live = () =>
    !signal.aborted && client.session === session && session.turn === turn
  check(
    live() && client.snapshot.phase === 'sending',
    'Tool request unavailable',
  )
  const step: Step = { callId, code, requests: [], ms: 0 }
  let start = performance.now()
  try {
    const allowed = await new Promise<boolean>((resolve) => {
      const cancel = () => turn.decide?.(false)
      turn.decide = (allow) => {
        signal.removeEventListener('abort', cancel)
        turn.decide = undefined
        resolve(allow)
      }
      signal.addEventListener('abort', cancel, { once: true })
      publish(client, {
        ...client.snapshot,
        phase: 'awaitingApproval',
        pending: { callId, name: 'eval', code },
      })
    })
    check(live(), 'Step cancelled')
    check(allowed, 'Step declined')
    start = performance.now()
    publish(client, {
      ...client.snapshot,
      phase: 'executing',
      pending: undefined,
    })
    let nextProposal = turn.proposal
    const value = await profile.run(
      { code },
      {
        callId,
        signal,
        attachment: turn.attachment,
        ctx: { ...turn.ctx, onRequest: (id) => step.requests.push(id) },
        setProposal(proposal) {
          if (live()) nextProposal = proposal
        },
      },
    )
    check(live(), 'Step cancelled')
    // Slop shows at most 16,000 characters of a tool result to the model.
    step.result = (
      typeof value === 'string' ? value : (JSON.stringify(value) ?? '')
    ).slice(0, 16000)
    turn.proposal = nextProposal
    return value
  } catch (error) {
    step.error = signal.aborted ? 'Step cancelled' : String(error)
    throw error
  } finally {
    if (
      client.session === session &&
      session.turn === turn &&
      !turn.signal.aborted
    ) {
      step.ms = performance.now() - start
      publish(client, {
        ...client.snapshot,
        phase: 'sending',
        pending: undefined,
        steps: [...client.snapshot.steps, step],
      })
    }
  }
}

async function send(client: Client, session: Session, input, ctx: Context) {
  const { prompt, context, attachment } = input
  check(
    !session.turn && !client.snapshot.running,
    'This thread is already running',
  )
  check(typeof prompt === 'string' && prompt.trim(), 'Write a message first')
  check(
    context === undefined ||
      (typeof context === 'string' &&
        new TextEncoder().encode(context).length <= 65536),
    'Context exceeds Slop’s 65,536-byte limit',
  )

  const cancel = new AbortController()
  const turn: Turn = { ctx, cancel, attachment, signal: cancel.signal }
  session.turn = turn
  publish(client, {
    ...idle(session.key, true),
    phase: 'sending',
    turn: ctx.request,
  })
  const active = () => client.session === session && session.turn === turn
  try {
    const answer = await awaitRemote(ctx, async (signal) => {
      turn.signal = AbortSignal.any([signal, cancel.signal])
      const lim = await remote(
        () => limits('agent'),
        'Could not check remaining budget',
      )
      check(!turn.signal.aborted && active(), 'Stopped')
      check(
        lim.available,
        'Check sign-in, model permissions and remaining budget',
      )
      return remote<{ text: string; truncated: boolean }>(
        () =>
          session.sdk.send(prompt, {
            context,
            signal: turn.signal,
            onText: ({ text }) => {
              if (active() && !turn.signal.aborted)
                publish(client, { ...client.snapshot, text })
            },
          }),
        'The model could not complete this message',
      )
    })
    check(active() && !turn.signal.aborted, 'Stopped')
    const { text, truncated } = answer
    publish(client, {
      ...client.snapshot,
      text,
      truncated,
      phase: 'done',
      running: false,
      proposal: turn.proposal,
    })
    return { text, truncated }
  } catch (e) {
    const stopped =
      turn.signal.aborted || (e instanceof Error && e.message === 'Stopped')
    if (active())
      publish(client, {
        ...client.snapshot,
        phase: stopped ? 'stopped' : 'error',
        pending: undefined,
        running: !!session.sdk.running,
        error: stopped ? 'Stopped' : String(e),
      })
    throw e
  } finally {
    cancel.abort()
    if (session.turn === turn) session.turn = undefined
  }
}

export function registerAgent(extra: Record<string, AgentProfile> = {}) {
  const profiles: Record<string, AgentProfile> = {
    chat: {
      system:
        'You are the PatchOS assistant. Answer clearly and concisely. You have no access to the desktop.',
    },
    ...extra,
  }
  const clients = new Map<number, Client>()
  const revoke = broker.onRevoke
  broker.onRevoke = (grant) => {
    revoke(grant)
    const client = clients.get(grant.owner.id)
    if (client && !broker.valid(client.grant)) client.dispose()
  }

  function client(ctx: Context): Client {
    const { owner } = ctx
    const grants = broker.grants.filter(
      (g) => g.to === 'agent' && g.owner === owner && broker.valid(g),
    )
    check(
      grants.length === 1 && grants[0].id === ctx.grantId,
      'Use a single agent import',
    )
    const grant = grants[0]
    const current = clients.get(owner.id)
    if (current) {
      check(
        current.grant === grant,
        'Agent session belongs to a different grant',
      )
      return current
    }
    const created: Client = {
      grant,
      listeners: new Set(),
      snapshot: idle(),
      dispose() {
        clients.delete(owner.id)
        dispose.get(owner.id)?.delete(created.dispose)
        created.listeners.clear()
        detach(created)
      },
    }
    clients.set(owner.id, created)
    dispose.get(owner.id)?.add(created.dispose)
    return created
  }

  const watch = stream('agent', 'watch', (owner, notify) => {
    const current = clients.get(owner.id)
    check(current, 'Open an agent stream first')
    notify(structuredClone(current.snapshot))
    current.listeners.add(notify)
    return () => current.listeners.delete(notify)
  })

  function prefix(ctx: Context) {
    check(ctx.owner.label, 'Missing application ID')
    return 'patchos:' + encodeURIComponent(ctx.owner.label) + ':'
  }
  function profileName(key: string, ctx: Context) {
    const base = prefix(ctx)
    if (typeof key !== 'string' || !key.startsWith(base) || key.length > 200)
      return
    const [name, id, rest] = key.slice(base.length).split(':')
    if (
      rest === undefined &&
      Object.hasOwn(profiles, name) &&
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)
    )
      return name
  }

  async function open({ create, key }, ctx: Context) {
    const target = client(ctx)
    check(
      !target.session?.turn,
      'Stop the current message before changing threads',
    )
    if (create) {
      check(
        !key &&
          typeof create.title === 'string' &&
          create.title.trim() &&
          typeof create.profile === 'string',
        'Choose a profile and thread title',
      )
      key = prefix(ctx) + create.profile + ':' + crypto.randomUUID()
    }
    const name = profileName(key, ctx)
    check(name, 'Invalid agent thread or profile')
    const profile = profiles[name]
    const rights = ['limits', 'list', 'open', 'send', 'watch', 'stop', 'close']
    if (profile.tool) rights.push('decide')
    check(
      rights.every((m) => target.grant.methods.includes(m)),
      'Missing agent profile permissions',
    )
    const tools = profile.tool
      ? [
          {
            ...profile.tool,
            mode: 'human',
            execute: (input, details) =>
              execute(target, session, profile, input, details),
          },
        ]
      : []
    // Reserve before awaiting open. Only this selection can install a connection.
    if (target.session) detach(target)
    const session: Session = { key }
    target.session = session
    try {
      return await awaitRemote(ctx, async (signal) => {
        const current = () => target.session === session && !signal.aborted
        const agent = await remote(
          () => capability('agent'),
          'Check sign-in and model access',
        )
        check(current(), 'Thread selection changed')
        const { title, model, modelTier, effort } = create ?? {}
        const sdk = await remote<any>(
          () =>
            agent.open(key, {
              title,
              model,
              modelTier,
              effort,
              tools,
              system: profile.system,
            }),
          'Could not open conversation',
        )
        if (!current()) {
          sdk.close()
          throw Error('Thread selection changed')
        }
        session.sdk = sdk
        const rows = await history(sdk)
        check(current(), 'Thread selection changed')
        session.off = sdk.on(({ name }) => observe(target, session, name))
        const { labels = {} } = sdk.info
        const running = !!(sdk.running || sdk.info.running)
        publish(target, idle(key, running))
        return {
          key,
          profile: name,
          title: sdk.info.title,
          running,
          history: rows,
          usage: sdk.info.usage,
          model: labels.model,
          modelTier: labels.tier,
          effort: labels.effort,
        }
      })
    } catch (error) {
      if (target.session === session) detach(target)
      throw error
    }
  }

  function turn(ctx: Context, id: number) {
    const owner = client(ctx)
    const active = owner.session?.turn
    check(
      active && active.ctx.request === id && !active.signal.aborted,
      'No matching local turn',
    )
    return active
  }
  service('agent', {
    limits: (_, ctx) =>
      awaitRemote(ctx, () =>
        remote(() => limits('agent'), 'Could not load model access'),
      ),
    signIn: (_, ctx) =>
      awaitRemote(ctx, async () => {
        await remote(signIn, 'Open the live Slop app to sign in')
        return { ok: true }
      }),
    list: (_, ctx) =>
      awaitRemote(ctx, async () => {
        const agent = await remote(
          () => capability('agent'),
          'Check sign-in and model access',
        )
        const rows = await remote<any[]>(
          () => agent.list(),
          'Could not load conversations',
        )
        return rows.flatMap(({ key, title, running, updated, usage }) => {
          const profile = profileName(key, ctx)
          return profile
            ? [{ key, title, profile, running, updated, usage }]
            : []
        })
      }),
    open,
    watch: (input, ctx) => {
      client(ctx)
      return watch(input, ctx)
    },
    send: (input, ctx) => {
      const owner = client(ctx)
      const selected = owner.session
      check(
        selected?.off && selected.key === input.key,
        'Select the thread before sending',
      )
      return send(owner, selected, input, ctx)
    },
    stop: (input, ctx) => {
      turn(ctx, input.turn).cancel.abort()
      return { ok: true }
    },
    decide: (input, ctx) => {
      const active = turn(ctx, input.turn)
      check(
        active.decide &&
          client(ctx).snapshot.pending?.callId === input.callId &&
          typeof input.allow === 'boolean',
        'No matching tool request',
      )
      active.decide(input.allow)
      return { ok: true }
    },
    close: ({ key }, ctx) => {
      const owner = client(ctx)
      check(
        owner.session && owner.session.key === key,
        'Thread selection changed',
      )
      detach(owner)
      return { ok: true }
    },
  })
  expose('agent')
}
