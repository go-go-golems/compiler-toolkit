import type { Context } from '../os/kernel'
import { service, expose } from './runtime'

// Only the live page receives Slop's SDK. Local and static copies can still
// verify and open packages whose manifests mention these services.
function page() {
  return (globalThis as any).claude
}

export async function signIn() {
  const slop = await page()?.use('slop')
  if (!slop) throw Error('Open the live Slop app to sign in')
  await slop.signIn()
}

async function access(name: 'agent' | 'sample' | 'slop') {
  const runtime = page()
  if (!runtime) return { live: false, guest: false, sdk: null }
  const slop = await runtime.use('slop')
  const { guest } = await slop.visitor()
  const sdk = guest ? null : name === 'slop' ? slop : await runtime.use(name)
  return { live: true, guest, sdk }
}

export async function capability(name: 'agent' | 'sample' | 'slop') {
  const { live, guest, sdk } = await access(name)
  if (!live) throw Error('Open PatchOS on a live Slop host')
  if (guest) throw Error('Sign in to use this feature')
  if (!sdk) throw Error('Model access is disabled for this app')
  return sdk
}

export async function limits(name: 'agent' | 'sample') {
  const { live, guest, sdk } = await access(name)
  if (!sdk) return { live, guest, available: false, models: [] }
  const info = await sdk.limits()
  return {
    ...info,
    live,
    guest,
    available:
      !!info.available && info.allowed !== false && info.remaining !== 0,
  }
}

// Suspend only the request deadline. The kernel still accounts for this job,
// and revocation, cancellation and process destruction still abort its signal.
export async function awaitRemote<T>(
  ctx: Context,
  run: (s: AbortSignal) => Promise<T>,
): Promise<T> {
  const { signal } = ctx
  signal.throwIfAborted()
  const release = ctx.holdDeadline?.()
  let abort: () => void
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(Error('Cancelled'))
    signal.addEventListener('abort', abort, { once: true })
  })
  try {
    return await Promise.race([cancelled, run(signal)])
  } finally {
    signal.removeEventListener('abort', abort!)
    release?.()
  }
}

function generate(json: boolean) {
  return (input, ctx) =>
    awaitRemote(ctx, async (signal) => {
      const { prompt, context = '', model, modelTier, effort } = input
      if (
        typeof prompt !== 'string' ||
        !prompt.trim() ||
        typeof context !== 'string'
      )
        throw Error('Expected a prompt and optional text context')
      const sample = await capability('sample')
      const info = await sample.limits()
      if (!info.available || info.allowed === false || info.remaining === 0)
        throw Error('Check model access and remaining budget')
      const text = context ? prompt + '\n\nSelected text:\n' + context : prompt
      if (new TextEncoder().encode(text).length > info.maxPromptBytes)
        throw Error('Select less text for the model')
      const options = { signal, model, modelTier, effort }
      signal.throwIfAborted()
      try {
        return json
          ? await sample.json(text, options)
          : await sample(text, options)
      } catch (e: any) {
        throw Error(
          e.code === 'invalid_json'
            ? 'Model returned invalid JSON'
            : 'Model call failed',
        )
      }
    })
}

export function registerSlop() {
  const actions = ['listProjects', 'saveProject', 'loadProject']
  service(
    'actor',
    Object.fromEntries(
      actions.map((name) => [
        name,
        (body, ctx) =>
          awaitRemote(ctx, async (signal) => {
            const slop = await capability('slop')
            signal.throwIfAborted()
            try {
              return await slop.call(name, body)
            } catch (e: any) {
              if (e.code === 'not_found') throw Error('No saved project')
              if (e.code === 'invalid_argument')
                throw Error('Check the name and project size')
              if (e.code === 'permission_denied')
                throw Error('Project access denied')
              throw Error(
                'Slop action failed. Check the saved revision before retrying.',
              )
            }
          }),
      ]),
    ),
  )
  expose('actor')
  service('llm', {
    limits: (_, c) => awaitRemote(c, () => limits('sample')),
    signIn: (_, c) => awaitRemote(c, signIn),
    generate: generate(false),
    json: generate(true),
  })
  expose('llm')
}
