import { useState, useEffect, useRef } from 'react'
import { md } from '@go-go-golems/ctk-workbench/page'
import { runtime, send, stop, account, history } from './agent'
import { preview, edit } from './session'
import { manual } from './evaluate'
import { benchmark } from './Panels'
import { lineChange } from './eval-tools'
function Review({ proposal, ctx, discard }) {
  const [result, setResult] = useState('')
  const [runner] = useState(() => new AbortController())
  useEffect(() => () => runner.abort(), [runner])
  const { line, before, after } = lineChange(ctx.text, proposal.text)
  return (
    <section>
      <h4>Proposed change · from line {line}</h4>
      {proposal.doc && <p>{String(proposal.doc.summary ?? proposal.doc)}</p>}
      <pre className="diff">
        <del>{before.join('\n')}</del>
        <ins>{after.join('\n')}</ins>
      </pre>
      <details>
        <summary>Full proposed draft</summary>
        <pre>{proposal.text}</pre>
      </details>
      <p>Preview runs the proposed code in a fresh Worker. Review it first.</p>
      <button
        className="btn"
        onClick={() => {
          setResult('Compiling…')
          ;(ctx.environment?.preview ?? preview)(
            proposal.text,
            runner.signal,
            setResult,
          )
        }}
      >
        Compile preview
      </button>
      <button
        className="btn"
        onClick={() => {
          ;(ctx.environment?.edit ?? edit)(proposal.text)
          discard()
          ctx.open('Code')
        }}
      >
        Apply to editor
      </button>
      <button className="btn" onClick={discard}>
        Discard
      </button>
      <p>{result}</p>
    </section>
  )
}
export function Agent({ ctx, file, bpm, player }) {
  const [tabs, setTabs] = useState<any[]>([])
  const [thread, select] = useState<any>()
  const [messages, log] = useState<any[]>([])
  const [proposal, setProposal] = useState<any>()
  const [prompt, setPrompt] = useState('')
  const [request, pending] = useState<any>()
  const [mode, setMode] = useState('ask')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [notice, warn] = useState('')
  const [member, setMember] = useState<any>()
  const [modelId, pick] = useState('')
  const [tier, setTier] = useState('default')
  const [effort, setEffort] = useState('auto')
  const feed = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (runtime)
      account(ctx.environment?.namespace)
        .then((info) => {
          setMember(info)
          if (!info.guest) {
            setTabs(info.tabs)
            pick(
              info.models.find((m) => m.tier === 'default')?.id ||
                info.models[0]?.id ||
                '',
            )
          }
        })
        .catch((e) => warn(String(e)))
  }, [])
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight
  }, [messages, proposal, request])
  async function switchTo(t?) {
    setProposal(null)
    select(t)
    warn('')
    log([])
    setPrompt('')
    if (!t) return input.current?.focus()
    setLoading(true)
    try {
      const [, , model, thinking, id] = t.key.split(':')
      setTier(model)
      pick(decodeURIComponent(id || ''))
      setEffort(thinking || 'auto')
      log(await history(t, ctx.environment))
    } catch (e) {
      warn(String(e))
    } finally {
      setLoading(false)
    }
  }
  function patch(delta) {
    log((m) => [...m.slice(0, -1), { ...m.at(-1), ...delta }])
  }
  function setAnswer(text) {
    patch({ text })
  }
  async function ask() {
    if (!prompt.trim() || busy || loading) return
    const t = thread || {
      key: [
        ctx.environment?.namespace ?? 'pulseJS',
        crypto.randomUUID(),
        tier,
        effort,
        encodeURIComponent(modelId),
      ].join(':'),
      title: prompt.trim().split('\n')[0],
    }
    if (!thread && runtime) {
      select(t)
      setTabs((old) => [t, ...old])
    }
    setPrompt('')
    setProposal(null)
    warn('')
    log((m) => [
      ...m,
      { role: 'user', text: prompt },
      { role: 'assistant', text: '', steps: [] },
    ])
    if (runtime) {
      setBusy(true)
      const steps: any[] = []
      await send(
        ctx,
        t,
        prompt,
        setAnswer,
        (text, doc) => setProposal({ id: ctx.id, text, doc }),
        (step) => {
          steps.push(step)
          patch({ steps: [...steps] })
        },
        { request: pending, mode, bpm, player },
      )
      setBusy(false)
      return
    }
    if (/bench|profile/i.test(prompt) && ctx.report) {
      setAnswer('Started an offline measurement. See Perf.')
      benchmark(file, bpm, /profile/i.test(prompt))
      ctx.open('Perf')
      return
    }
    if (
      /gain|volume|level/i.test(prompt) &&
      ctx.js &&
      !ctx.text.includes('pulse.component(') &&
      ctx.text.includes('.process(')
    ) {
      const match = ctx.text.match(/output\.write\((.*)\)/)
      if (match) {
        setProposal({
          id: ctx.id,
          text: ctx.text
            .replace(
              '.process(',
              '.param("trim", p => p.slider(0, 2).default(1))\n  .process(',
            )
            .replace(
              /\.process\(\(\{([^}]*)\}/,
              (_, args) =>
                '.process(({' +
                (args.includes('params') ? args : args + ', params') +
                '}',
            )
            .replace(
              match[0],
              'output.write((' + match[1] + ').mul(params.trim))',
            ),
        })
        setAnswer('Review a live output trim for a sample processor.')
        return
      }
    }
    if (ctx.focus) {
      setAnswer('Opened the selection in Why.')
      ctx.open('Why')
      return
    }
    setAnswer(ctx.status)
  }
  const suggestions = ctx.environment
    ? [
        'Explain the selected program',
        'Trace the last Play request',
        'Check the draft and suggest one change',
      ]
    : runtime
      ? [
          'Explain the selected operation',
          'Add a live output trim',
          'Build a stereo-like chorus in mono',
        ]
      : ['Add a gain slider', 'Benchmark', 'Profile blocks']
  const settings = (label, value, set, options) => (
    <div className="segments">
      <span>{label}</span>
      {options.map(([k, name]) => (
        <button
          key={k}
          disabled={busy || (label !== 'Mode' && !!thread)}
          aria-pressed={k === value}
          onClick={() => set(k)}
        >
          {name}
        </button>
      ))}
    </div>
  )
  if (ctx.environment && !runtime)
    return (
      <article>
        <h3>PatchOS · Offline</h3>
        <p>
          The editor and all five services run here. Open the hosted Slop build
          for model conversations. The agent can inspect a snapshot and stage
          changes for review.
        </p>
        <pre>{ctx.environment.manual}</pre>
      </article>
    )
  if (runtime && !member?.available)
    return (
      <div className="conversation">
        <div className="starters">
          <small>Coding agent</small>
          <h2>{member?.guest ? 'Sign in to chat' : 'Slop model access'}</h2>
          {member?.guest ? (
            <>
              <p>
                Explore the compiler, edit a processor and play audio as a
                guest. Sign in to use your model budget and saved conversations.
              </p>
              <button onClick={member.signIn}>Sign in to Slop ↗</button>
            </>
          ) : (
            <p>
              {notice ||
                (member
                  ? 'Model unavailable. Check your Slop budget and backend.'
                  : 'Checking access…')}
            </p>
          )}
        </div>
      </div>
    )
  return (
    <div className="conversation">
      <div className="threads">
        <nav>
          {!thread && (
            <b>{runtime ? 'New conversation' : 'Offline commands'}</b>
          )}
          {tabs.map((t) => (
            <button
              disabled={busy || loading}
              key={t.key}
              aria-pressed={t.key === thread?.key}
              title={t.title}
              onClick={() => switchTo(t)}
            >
              {t.title || 'Pulse'}
            </button>
          ))}
        </nav>
        <button disabled={busy || loading} onClick={() => switchTo()}>
          ＋ New
        </button>
      </div>
      {runtime && (
        <div
          className="settings"
          title={
            thread ? 'Start a new conversation to change model settings' : ''
          }
        >
          {settings('Mode', mode, setMode, [
            ['ask', 'Ask'],
            ['auto', 'Auto'],
            ['read', 'Read-only'],
          ])}
          {member.models.length ? (
            <label>
              LunaRoute{' '}
              <select
                aria-label="LunaRoute"
                disabled={!!thread}
                value={modelId}
                onChange={(e) => {
                  pick(e.target.value)
                  const t = member.models.find(
                    (m) => m.id === e.target.value,
                  )?.tier
                  setTier(['quick', 'complex'].includes(t) ? t : 'default')
                }}
              >
                {!modelId && <option value="">{tier}</option>}
                {member.models.map((m) => (
                  <option value={m.id} key={m.id}>
                    {m.name || m.id}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            settings('Model', tier, setTier, [
              ['quick', 'Fast'],
              ['default', 'Standard'],
              ['complex', 'Deep'],
            ])
          )}
          {settings('Thinking', effort, setEffort, [
            ['auto', 'Auto'],
            ['low', 'Low'],
            ['medium', 'Med'],
            ['high', 'High'],
          ])}
        </div>
      )}
      <div className="transcript" ref={feed} role="log">
        {runtime && (
          <details>
            <summary>eval · Workbench API</summary>
            <pre>{ctx.environment?.manual ?? manual}</pre>
            <p>
              Ask reviews every step. Auto runs trusted JavaScript immediately.
              Read-only runs code and offline tests but blocks workbench
              changes. These modes are not security sandboxes.
            </p>
          </details>
        )}
        {notice && <p className="warning">{notice}</p>}
        {loading
          ? 'Loading conversation…'
          : !messages.length && (
              <div className="starters">
                <small>{runtime ? 'Coding agent' : 'PULSE / LOCAL'}</small>
                <h2>
                  {runtime ? 'What should change?' : 'Try a workbench command'}
                </h2>
                <p>
                  {runtime
                    ? 'Send includes the draft, controls, selection and latest measurements. Review edits here before you run them.'
                    : 'Open Pulse on Slop for a model conversation. These shortcuts run locally.'}
                </p>
                {suggestions.map((s) => (
                  <button
                    key={s}
                    onClick={() => {
                      setPrompt(s)
                      input.current?.focus()
                    }}
                  >
                    {s} ↗
                  </button>
                ))}
              </div>
            )}
        {messages.map((m, i) => (
          <div key={i} className={'message ' + m.role}>
            <small>
              {m.role === 'user'
                ? 'You'
                : m.role === 'error'
                  ? 'Error'
                  : runtime
                    ? 'Agent'
                    : 'Local'}
              {busy && i === messages.length - 1 ? ' · Working…' : ''}
            </small>
            {m.steps?.map((s, j) => (
              <details key={j}>
                <summary>
                  <b>{s.name}</b>
                  <code>{s.input.code.split('\n')[0]}</code>
                  <small>{s.error ? 'Failed' : s.ms.toFixed(1) + ' ms'}</small>
                </summary>
                <pre>
                  {s.input.code}
                  {'\n'}
                  {s.result}
                </pre>
              </details>
            ))}
            {m.role === 'user' ? (
              <div>{m.text}</div>
            ) : (
              <div dangerouslySetInnerHTML={{ __html: md(String(m.text)) }} />
            )}
          </div>
        ))}
        {request && (
          <article>
            <h4>Run this JavaScript step?</h4>
            <pre>{request.code}</pre>
            <button onClick={() => request.resolve(true)}>Run this step</button>
            <button onClick={() => request.resolve(false)}>Decline</button>
          </article>
        )}
        {proposal &&
          (proposal.id === ctx.id ? (
            <article>
              <Review
                key={proposal.text}
                proposal={proposal}
                ctx={ctx}
                discard={() => setProposal(null)}
              />
            </article>
          ) : (
            <p>Draft changed. Ask for an updated proposal.</p>
          ))}
      </div>
      <div className="compose">
        <small>
          {ctx.environment?.language ?? (ctx.js ? 'JavaScript' : 'Pulse JSON')}{' '}
          · #{ctx.id} {ctx.focus ? ' · ' + ctx.focus.text : ''}
        </small>
        <textarea
          rows={3}
          aria-label="Message"
          ref={input}
          placeholder="Ask about the draft or propose an edit…"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault()
              ask()
            }
          }}
        />
        <footer>
          <small>Enter sends · Shift+Enter for a new line</small>
          <button
            disabled={loading || (!busy && !prompt.trim())}
            onClick={busy ? stop : ask}
          >
            {busy ? 'Stop' : runtime ? 'Send' : 'Run'}
          </button>
        </footer>
      </div>
    </div>
  )
}
