import { evaluate, manual } from './evaluate'
import { reference } from './builder'

export const runtime = (window as any).claude
let session, activeKey
let current
const evalTool = {
  name: 'eval',
  description: manual,
  inputSchema: {
    type: 'object',
    properties: { code: { type: 'string' } },
    required: ['code'],
  },
  async execute({ code }, { signal } = {} as any) {
    const turn = current
    if (!turn || typeof code !== 'string')
      throw Error('Expected code during a turn')
    const start = performance.now()
    const step = (result, error = false) =>
      turn.step({
        name: 'eval',
        input: { code },
        result,
        ms: performance.now() - start,
        error,
      })
    try {
      if (turn.mode === 'ask') {
        const approved = await new Promise<boolean>((resolve) => {
          const cancel = () => resolve(false)
          turn.cancel.signal.addEventListener('abort', cancel, { once: true })
          signal?.addEventListener('abort', cancel, { once: true })
          turn.request({ code, resolve })
        })
        turn.request(null)
        if (!approved) throw Error('Step declined')
      }
      const result = await evaluate(code, turn, signal)
      step(result)
      return result
    } catch (e) {
      step(String(e), true)
      throw e
    }
  },
}

export function stop() {
  current?.cancel.abort()
}
window.addEventListener('pagehide', () => {
  stop()
  session?.close()
  session = undefined
})

export async function account(namespace = 'pulseJS') {
  const slop = await runtime.use('slop')
  const visitor = await slop.visitor()
  if (visitor.guest) return { guest: true, signIn: () => slop.signIn() }

  const agent = await runtime.use('agent')
  if (!agent) throw Error('Agent unavailable. Check the Slop sample policy.')
  const limits = await agent.limits()
  const models = limits.models?.filter((m) => m.provider === 'lunaroute') ?? []
  const tabs = limits.available
    ? (await agent.list()).filter((t) => t.key.startsWith(namespace + ':'))
    : []
  return { guest: false, models, tabs, available: limits.available }
}

async function open(thread, env?) {
  if (session && activeKey === thread.key) return session
  session?.close()
  session = undefined
  const agent = await runtime.use('agent')
  if (!agent) throw Error('Agent unavailable. Check the Slop sample policy.')
  const [, , modelTier, effort, model] = thread.key.split(':')
  activeKey = thread.key
  session = await agent.open(thread.key, {
    title: thread.title,
    modelTier,
    model: model ? decodeURIComponent(model) : undefined,
    effort: effort === 'auto' ? undefined : effort,
    system:
      env?.manual ??
      'You help author Pulse audio processors. ' +
        manual +
        ' DSP builder API ' +
        JSON.stringify(reference),
    tools: [{ ...evalTool, description: env?.manual ?? manual }],
  })
  return session
}
export async function history(thread, env?) {
  return (await (await open(thread, env)).history()).filter((m) =>
    ['user', 'assistant', 'error'].includes(m.role),
  )
}
export async function send(ctx, thread, prompt, answer, propose, step, config) {
  if (current) return
  const cancel = new AbortController()
  current = {
    ...config,
    ctx,
    propose(text, doc) {
      if (current) current.draft = text
      propose(text, doc)
    },
    cancel,
    draft: ctx.text,
    step,
  }
  try {
    const agent = await runtime.use('agent')
    const limits = await agent?.limits()
    if (
      !limits?.available ||
      limits.allowed === false ||
      limits.remaining === 0
    )
      throw Error(
        'Slop model unavailable. Check sign-in, sample policy and model budget.',
      )
    const context = JSON.stringify({
      mode: config.mode,
      language:
        ctx.environment?.language ?? (ctx.js ? 'javascript' : 'pulse/1'),
      source: ctx.text,
      diagnostic: ctx.status,
      controls: ctx.values,
      selection: ctx.focus,
      docs: ctx.docs,
      related: ctx.report
        ? [...ctx.related].map((i) => ctx.report.rows[i].text)
        : [],
      proof: ctx.report?.accesses.find((x) => x.at === ctx.focus?.site),
      measurement: ctx.measurement,
    })
    if (new TextEncoder().encode(context).length > 65536)
      throw Error(
        'Selection and draft exceed Slop’s 65536 byte context limit. Select a smaller example.',
      )
    await open(thread, ctx.environment)
    if (cancel.signal.aborted) return answer('Stopped')
    const result = await session.send(prompt, {
      context,
      signal: cancel.signal,
      onText: ({ text }) => answer(text),
    })
    answer(result.text + (result.truncated ? ' (round limit reached)' : ''))
  } catch (e) {
    answer(String(e))
  } finally {
    current = undefined
  }
}
