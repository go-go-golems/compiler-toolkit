import { useEffect, useRef, useState } from 'react'
import { Code, PackageData, Explorer } from 'patchos/ui'

const initial = { profile: 'code', model: '', modelTier: 'default', effort: '' }

function Settings({ options, set, locked, models }) {
  const change = (name, value) => {
    const next = { ...options, [name]: value }
    if (name === 'model') {
      const tier = models.find((m) => m.id === value)?.tier
      next.modelTier = ['quick', 'complex'].includes(tier) ? tier : 'default'
    }
    set(next)
  }
  function field(name, label, choices) {
    const value = options[name] ?? initial[name]
    return (
      <label>
        {label}
        <select
          aria-label={label}
          value={value}
          disabled={locked}
          onChange={(e) => change(name, e.target.value)}
        >
          {!choices.some(([id]) => id === value) && (
            <option value={value}>{value}</option>
          )}
          {choices.map(([id, text]) => (
            <option value={id} key={id}>
              {text}
            </option>
          ))}
        </select>
      </label>
    )
  }
  return (
    <div className="ca-settings">
      {field('profile', 'Mode', [
        ['code', 'Coding · ask first'],
        ['chat', 'Chat only'],
      ])}
      {field('model', 'Model', [
        ['', 'Host default'],
        ...models.map((m) => [m.id, m.name || m.id]),
      ])}
      <div>
        {field('modelTier', 'Tier', [
          ['quick', 'Quick'],
          ['default', 'Default'],
          ['complex', 'Deep'],
        ])}
        {field('effort', 'Effort', [
          ['', 'Auto'],
          ['low', 'Low'],
          ['medium', 'Medium'],
          ['high', 'High'],
        ])}
      </div>
      {locked && <small>New threads can use different settings.</small>}
    </div>
  )
}

function Step({ step, inspect }) {
  const { code, callId, ms, result, error, requests } = step
  return (
    <div className="ca-step">
      <details>
        <summary>
          <b>eval</b> · {error ? 'Failed' : 'Completed'}
          <small>{Math.round(ms)} ms</small>
        </summary>
        <small>Call {callId}</small>
        <pre>{code}</pre>
        <strong>{error ? 'Error' : 'Result'}</strong>
        <pre>{error || result || 'No return value'}</pre>
      </details>
      {requests?.length > 0 && (
        <div className="ca-links">
          {requests.map((n) => (
            <button key={n} onClick={() => inspect(n)}>
              Request #{n} ↗
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Approval({ pending, decide, waiting, name }) {
  return (
    <section className="ca-approval" aria-label="Tool approval">
      <div className="ca-between">
        <b>Review eval</b>
        <small>{pending.callId}</small>
      </div>
      <pre tabIndex={0}>{pending.code}</pre>
      <p>
        This step can read {name}, inspect requests and propose edits. Its
        result goes to the model.
      </p>
      <div className="ca-end">
        <button onClick={() => decide(false)} disabled={waiting}>
          Decline
        </button>
        <button
          className="primary"
          onClick={() => decide(true)}
          disabled={waiting}
        >
          Allow once
        </button>
      </div>
    </section>
  )
}

function Change({ change }) {
  const { path, line, before, after, doc } = change
  function rows(lines, sign) {
    return lines.map((value, i) => (
      <div key={sign + i} className={sign === '+' ? 'ca-add' : 'ca-remove'}>
        <small>
          {line + i} {sign}
        </small>
        <code>{value}</code>
      </div>
    ))
  }
  return (
    <section className="ca-change">
      <div className="ca-between">
        <strong>{path}</strong>
        <small>
          +{after.length} −{before.length}
        </small>
      </div>
      {doc?.summary && <p>{String(doc.summary)}</p>}
      {rows(before, '−')}
      {rows(after, '+')}
    </section>
  )
}

function Review({ proposal, inspect }) {
  if (!proposal)
    return (
      <p className="ca-quiet">Edits from approved steps will appear here.</p>
    )
  const issue = proposal.diagnostic
  return (
    <div className="ca-diff">
      <div className="ca-between">
        <b>{proposal.built ? 'Build verified' : 'Unbuilt changes'}</b>
        {proposal.request && (
          <button onClick={() => inspect(proposal.request)}>
            Request #{proposal.request} ↗
          </button>
        )}
      </div>
      {issue && (
        <p role="alert">
          {issue.file && (
            <b>
              {issue.file}
              {issue.line ? ' · L' + issue.line : ''}{' '}
            </b>
          )}
          {issue.message}
        </p>
      )}
      {!proposal.changes.length && (
        <p>No edits. Preview opens the original project.</p>
      )}
      {proposal.preview && proposal.changes.length > 0 && (
        <p>
          Preview requested by the agent. Review the changes before opening a
          window.
        </p>
      )}
      {proposal.changes.map((change) => (
        <Change key={change.path} change={change} />
      ))}
    </div>
  )
}

function sameFiles(a, b) {
  return (
    a.code === b.code &&
    Object.keys(a.files).length === Object.keys(b.files).length &&
    Object.keys(a.files).every((path) => a.files[path] === b.files[path])
  )
}

export default function CodingAgent({ os }) {
  const [limits, account] = useState(null)
  const [threads, list] = useState([])
  const [thread, select] = useState(null)
  const [settings, configure] = useState(initial)
  const [messages, show] = useState([])
  const [draft, write] = useState('')
  const [stream, update] = useState(null)
  const [sending, sendState] = useState(false)
  const [deciding, wait] = useState(false)
  const [opening, lock] = useState(false)
  const [error, report] = useState('')
  const [notice, note] = useState('')
  const [screen, view] = useState('Chat')
  const [tab, display] = useState('Source')
  const [names, projects] = useState([])
  const [name, choose] = useState('Counter')
  const [exploring, explore] = useState()
  const [target, attach] = useState(null)
  const [path, file] = useState('app.js')
  const [proposal, propose] = useState(null)
  const [share, include] = useState(false)
  const [building, compile] = useState(false)
  const version = useRef(0)
  const key = useRef('')
  const latest = useRef(null)
  const feed = useRef(null)
  const follow = useRef(true)
  const composer = useRef(null)

  const ready = !!limits?.available
  const live = !!limits?.live
  const guest = !!limits?.guest
  const models = limits?.models ?? []
  const lunar = models.filter((m) => m.provider === 'lunaroute')
  const options = thread || settings
  const coding = options.profile === 'code'
  const other = !sending && !!(stream?.running ?? thread?.running)
  const busy = sending || opening || building || other
  const pending = sending && stream?.pending
  const project = target?.project
  const changed = !!proposal?.changes.length
  const viewing = changed ? proposal.project : project
  const source =
    viewing && (path === 'app.js' ? viewing.code : viewing.files[path])
  const paths = project ? ['app.js', ...Object.keys(project.files)] : []
  const title = thread?.title || 'New thread'
  const disabled = !ready || busy || (coding && !target?.id)
  const chat = (method, data) => os.call('chat', method, data)
  const builder = (method, data) => os.call('builder', method, data)
  const failed = (e) => report(e.message || String(e))
  const tool = (title, input) => os.call('launcher', 'tool', { title, input })
  const inspect = (request) =>
    tool('System Inspector', { request }).catch(failed)

  async function load(label) {
    const revision = ++version.current
    choose(label)
    file('app.js')
    display('Source')
    propose(null)
    attach(null)
    include(false)
    report('')
    note('Compiling ' + label + '…')
    try {
      const p = await builder('project', { name: label })
      if (version.current !== revision) return
      attach({ name: label, project: p, revision })
      const result = await builder('build', { ...p, baseline: true })
      if (version.current !== revision) return
      attach({
        name: label,
        project: p,
        revision,
        id: result.bundle?.manifest.id,
        bundle: result.bundle,
        trace: result.trace,
      })
      note(result.diagnostic?.message || '')
    } catch (e) {
      if (version.current === revision) note(e.message || String(e))
    }
  }

  async function connect() {
    const access = await chat('limits')
    account(access)
    if (!access.available) return
    const preferred = (access.models || []).filter(
      (m) => m.provider === 'lunaroute',
    )
    const first = preferred.find((m) => m.tier === 'default') || preferred[0]
    if (first)
      configure({
        ...initial,
        model: first.id,
        modelTier: ['quick', 'complex'].includes(first.tier)
          ? first.tier
          : 'default',
      })
    list(await chat('list'))
  }

  useEffect(() => {
    builder('list')
      .then((items) => {
        projects(items)
        return load(
          items.includes('Installed · local.counter')
            ? 'Installed · local.counter'
            : 'Counter',
        )
      })
      .catch(failed)
    connect().catch((e) => {
      account((value) => value || {})
      failed(e)
    })
    return os.watch('chat', 'watch', (snapshot) => {
      if (!snapshot.key || snapshot.key !== key.current) return
      latest.current = snapshot
      update(snapshot)
      if (snapshot.history) {
        show(snapshot.history)
        chat('list').then(list).catch(failed)
        chat('limits').then(account).catch(failed)
      }
      if (snapshot.phase === 'idle' && snapshot.error) report(snapshot.error)
      const p = snapshot.proposal
      if (snapshot.phase === 'done' && p?.revision === version.current) {
        propose(p)
        if (p.changes.length || p.preview) display('Diff')
      }
    })
  }, [os])

  useEffect(() => {
    if (follow.current && feed.current)
      feed.current.scrollTop = feed.current.scrollHeight
  }, [messages, stream, screen, sending])

  function clearTurn(keepDraft = false) {
    latest.current = null
    update(null)
    include(false)
    report('')
    if (!keepDraft) {
      propose(null)
      display('Source')
    }
    follow.current = true
  }

  async function switchTo(id) {
    lock(true)
    try {
      if (thread && !id) await chat('close', { key: thread.key })
      const next = id ? await chat('open', { key: id }) : null
      key.current = next?.key || ''
      clearTurn()
      select(next)
      show(next?.history || [])
      write('')
      view(id ? 'Chat' : 'Threads')
    } catch (e) {
      // The server detaches the old session before it opens a new one.
      key.current = ''
      clearTurn()
      select(null)
      show([])
      view('Chat')
      failed(e)
    } finally {
      lock(false)
    }
  }

  async function ask() {
    const prompt = draft.trim()
    if (!prompt || disabled) return
    sendState(true)
    const attachment = coding
      ? {
          id: target.id,
          name,
          project,
          draft: changed ? proposal.project : undefined,
          revision: target.revision,
        }
      : undefined
    const context = coding
      ? 'Selected project: ' +
        name +
        ' (' +
        target.id +
        ')' +
        (changed
          ? '\nContinue from the staged changes. They have not been installed.'
          : '') +
        (share ? '\nFile ' + path + '\n' + source : '')
      : undefined
    clearTurn(changed)
    try {
      let session = thread
      if (!session) {
        const create = {
          title: prompt.split('\n')[0],
          profile: settings.profile,
          modelTier: settings.modelTier,
        }
        if (settings.model) create.model = settings.model
        if (settings.effort) create.effort = settings.effort
        session = await chat('open', { create })
        key.current = session.key
        select(session)
        list((previous) => [
          session,
          ...previous.filter((x) => x.key !== session.key),
        ])
      }
      write('')
      show((previous) => [...previous, { role: 'user', text: prompt }])
      const answer = await chat('send', {
        key: session.key,
        prompt,
        context,
        attachment,
      })
      const row = {
        role: 'assistant',
        text: answer.text,
        steps: latest.current?.steps,
        truncated: answer.truncated,
      }
      show((previous) => [...previous, row])
    } catch (e) {
      const stopped = latest.current?.phase === 'stopped'
      show((previous) => [
        ...previous,
        {
          role: 'error',
          steps: latest.current?.steps,
          text: stopped ? 'Stopped' : e.message || String(e),
        },
      ])
      if (!stopped) write(prompt)
    } finally {
      sendState(false)
      chat('list').then(list).catch(failed)
      chat('limits').then(account).catch(failed)
    }
  }

  async function decide(allow) {
    if (deciding || !pending) return
    wait(true)
    try {
      await chat('decide', { turn: stream.turn, callId: pending.callId, allow })
    } catch (e) {
      failed(e)
    } finally {
      wait(false)
    }
  }

  async function handoff(action) {
    compile(true)
    const revision = target.revision
    const next = viewing
    const base = changed ? proposal.base : project
    try {
      report('')
      if (
        changed &&
        (proposal.revision !== revision ||
          proposal.id !== target.id ||
          proposal.name !== name)
      )
        throw Error('Review the selected project again.')
      const fresh = await builder('project', { name })
      if (version.current !== revision) return
      if (!sameFiles(fresh, base)) {
        throw Error(
          'The original changed. Select the project again to reload it.',
        )
      }
      if (action === 'Studio') {
        await tool('App Studio', {
          draft: {
            key: 'project/' + crypto.randomUUID(),
            project: next,
            fromAgent: name,
          },
        })
      } else {
        const result = await builder('build', next)
        if (version.current !== revision) return
        if (result.diagnostic) {
          if (!changed) throw Error(result.diagnostic.message)
          propose({ ...proposal, built: false, diagnostic: result.diagnostic })
          display('Diff')
          return
        }
        if (action === 'Explore') {
          explore(result.trace)
          return
        }
        const install = action === 'Install'
        const reply = await builder(install ? 'install' : 'preview', {
          bundle: result.bundle,
        })
        if (install && reply.approved && version.current === revision) {
          const label = 'Installed · ' + result.bundle.manifest.id
          projects(await builder('list'))
          await load(label)
          note('Installed · New launches use this version.')
        }
      }
    } catch (e) {
      failed(e)
      view('Chat')
    } finally {
      compile(false)
    }
  }

  function suggest(text) {
    write(text)
    composer.current?.focus()
  }
  if (exploring)
    return (
      <Explorer os={os} build={exploring} onClose={() => explore(undefined)} />
    )
  const status = !limits
    ? 'Connecting'
    : !live
      ? 'Offline'
      : guest
        ? 'Guest'
        : !ready
          ? 'Unavailable'
          : pending
            ? 'Review needed'
            : sending
              ? 'Working'
              : other
                ? 'Busy elsewhere'
                : 'Online'
  const prompts =
    name === 'Counter'
      ? [
          'Make Increment add two and propose a preview.',
          'Show the bytecode for the increment handler.',
        ]
      : name === 'Score Notes'
        ? [
            'Show how Save sends the score to the actor.',
            'Add a word count to ScoreNotes.jsx and build it.',
          ]
        : [
            'Explain how ' + name + ' works.',
            'Suggest one focused improvement and build it.',
          ]
  const focus = (next) => {
    display(next)
    view('Project')
  }
  const actionBlocked = !target?.id || busy
  const lines = sending
    ? [
        ...messages,
        { role: 'assistant', steps: stream?.steps, text: stream?.text || '' },
      ]
    : messages
  return (
    <div className="ca" data-panel={screen}>
      <nav className="ca-switch" aria-label="Agent views">
        {['Threads', 'Chat', 'Project'].map((label) => (
          <button
            key={label}
            aria-pressed={screen === label}
            onClick={() => view(label)}
          >
            {label}
            {label === 'Chat' && pending
              ? ' •'
              : label === 'Project' && changed
                ? ' •'
                : ''}
          </button>
        ))}
      </nav>
      <div className="ca-grid">
        <aside className="ca-rail">
          <div className="ca-head ca-between">
            <strong>Threads</strong>
            <button disabled={busy || !ready} onClick={() => switchTo(null)}>
              ＋ New
            </button>
          </div>
          <div className="ca-threads">
            {!threads.length && (
              <p className="ca-quiet">
                {ready
                  ? 'Send a message to start a thread.'
                  : 'Chat history lives on Slop.'}
              </p>
            )}
            {threads.map((t) => (
              <button
                key={t.key}
                disabled={busy}
                title={t.title}
                aria-current={t.key === thread?.key ? 'true' : undefined}
                onClick={() => switchTo(t.key)}
              >
                <strong>{t.title || 'Untitled'}</strong>
                <small>
                  {t.profile === 'chat' ? 'Chat' : 'Coding'}
                  {t.running ? ' · Active' : ''}
                </small>
                {t.usage && (
                  <small title={(t.usage.calls || 0) + ' model calls'}>
                    {(t.usage.input || 0).toLocaleString()} in ·{' '}
                    {(t.usage.output || 0).toLocaleString()} out
                  </small>
                )}
              </button>
            ))}
          </div>
          <Settings
            options={options}
            models={lunar.length ? lunar : models}
            set={configure}
            locked={!!thread || !ready || busy}
          />
          {Number.isFinite(limits?.remaining) && (
            <small className="ca-budget">
              {limits.remaining.toLocaleString()} tokens left
            </small>
          )}
          <button className="ca-to-chat" onClick={() => view('Chat')}>
            Back to chat →
          </button>
        </aside>

        <section className="ca-chat">
          <div className="ca-head ca-between">
            <strong title={title}>{title}</strong>
            <small className={ready ? 'ca-status available' : 'ca-status'}>
              {status}
            </small>
          </div>
          <div
            className="ca-feed"
            ref={feed}
            role="log"
            aria-label="Conversation"
            onScroll={(e) => {
              const el = e.currentTarget
              follow.current =
                el.scrollTop + el.clientHeight + 1 >= el.scrollHeight
            }}
          >
            {!lines.length && (
              <div className="ca-welcome">
                <span aria-hidden="true" className="ca-mark">
                  &gt;_
                </span>
                <h2>{ready ? 'What should change?' : 'Explore ' + name}</h2>
                <p>
                  {!limits
                    ? 'Checking model access…'
                    : !live
                      ? 'Browse the source and run a local preview. Open PatchOS on a live Slop host to chat.'
                      : guest
                        ? 'Sign in to use a model. Project inspection is available now.'
                        : !ready
                          ? 'Model access is unavailable. Check your Slop permissions and budget.'
                          : coding
                            ? 'Ask about this project. Review each code step before it runs.'
                            : 'Ask a question without sharing a project or using tools.'}
                </p>
                {guest && live && (
                  <button
                    className="primary"
                    onClick={() => chat('signIn').catch(failed)}
                  >
                    Sign in to Slop ↗
                  </button>
                )}
                {ready &&
                  coding &&
                  prompts.map((x) => (
                    <button key={x} onClick={() => suggest(x)}>
                      {x} <b>↗</b>
                    </button>
                  ))}
                {!ready && (
                  <button onClick={() => focus('Bytecode')}>
                    Inspect bytecode <b>→</b>
                  </button>
                )}
              </div>
            )}
            {lines.map((m, i) => (
              <div className={'ca-msg ca-' + m.role} key={i}>
                <small>
                  {m.role === 'user'
                    ? 'YOU'
                    : m.role === 'assistant'
                      ? 'AGENT'
                      : 'NOTICE'}
                </small>
                {m.steps?.map((s) => (
                  <Step key={s.callId} step={s} inspect={inspect} />
                ))}
                {m.text && <div>{m.text}</div>}
                {sending && i === lines.length - 1 && !pending && (
                  <small className="ca-live">
                    {stream?.phase === 'executing'
                      ? 'Running eval…'
                      : 'Working…'}
                  </small>
                )}
                {m.truncated && <small>Response truncated</small>}
              </div>
            ))}
          </div>
          {pending && (
            <Approval
              pending={pending}
              decide={decide}
              waiting={deciding}
              name={name}
            />
          )}
          {(changed || proposal?.preview) && !pending && (
            <button className="ca-review" onClick={() => focus('Diff')}>
              {changed
                ? 'Review ' +
                  proposal.changes.length +
                  (proposal.changes.length === 1
                    ? ' changed file'
                    : ' changed files')
                : 'Review preview request'}{' '}
              →
            </button>
          )}
          {error && (
            <div role="alert" className="ca-between ca-alert">
              {error}
              <button onClick={() => report('')} aria-label="Dismiss error">
                ×
              </button>
            </div>
          )}
          <div className="ca-compose">
            {coding && (
              <div className="ca-context">
                <button
                  title="Inspect local source"
                  onClick={() => focus('Source')}
                >
                  {target?.id || name} ↗
                </button>
                <label title="Send the full text of this file with your next message">
                  <input
                    type="checkbox"
                    checked={share}
                    disabled={busy || !source || !ready}
                    onChange={(e) => include(e.target.checked)}
                  />{' '}
                  Include {path}
                </label>
              </div>
            )}
            <div className="ca-input">
              <textarea
                rows={2}
                value={draft}
                aria-label="Message"
                placeholder={
                  ready
                    ? coding
                      ? 'Ask about ' + name + '…'
                      : 'Message…'
                    : 'Chat unavailable'
                }
                disabled={!ready || busy}
                onChange={(e) => write(e.target.value)}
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
              <div className="ca-between">
                <small>
                  {other
                    ? 'Running in another window'
                    : changed
                      ? 'Continuing from draft'
                      : !coding
                        ? 'Chat only'
                        : share
                          ? 'Project + full file'
                          : 'Name + ID · eval asks'}
                </small>
                {sending ? (
                  <button
                    disabled={!stream?.turn}
                    onClick={() =>
                      chat('stop', { turn: stream.turn }).catch(failed)
                    }
                  >
                    ■ Stop
                  </button>
                ) : (
                  <button
                    className="primary"
                    disabled={disabled || !draft.trim()}
                    onClick={ask}
                  >
                    Send ↑
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        <aside className="ca-project">
          <div className="ca-head ca-between">
            <strong>Project</strong>
            {target?.trace && (
              <button
                disabled={busy}
                onClick={() =>
                  changed ? handoff('Explore') : explore(target.trace)
                }
              >
                Explore ↗
              </button>
            )}
            <select
              aria-label="Selected project"
              disabled={busy}
              value={name}
              onChange={(e) => load(e.target.value)}
            >
              {names.map((n) => (
                <option value={n} key={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div className="ca-views">
            {['Source', 'Diff', 'Bytecode'].map((x) => (
              <button
                key={x}
                aria-pressed={tab === x}
                onClick={() => display(x)}
              >
                {x}
                {x === 'Diff' && changed ? ' · ' + proposal.changes.length : ''}
              </button>
            ))}
          </div>
          {notice && <p className="ca-quiet">{notice}</p>}
          {project && tab === 'Source' && (
            <select
              className="ca-path"
              aria-label="Project file"
              disabled={sending}
              value={path}
              onChange={(e) => {
                file(e.target.value)
                include(false)
              }}
            >
              {paths.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          )}
          {changed && tab !== 'Diff' && (
            <small className="ca-base">
              {tab === 'Source' ? 'Proposed source' : 'Original bytecode'} ·
              review edits in Diff
            </small>
          )}
          <div className="ca-view">
            {tab === 'Source' && project && <Code js value={source} />}
            {tab === 'Bytecode' && target?.bundle && (
              <PackageData bundle={target.bundle} />
            )}
            {tab === 'Diff' && <Review proposal={proposal} inspect={inspect} />}
          </div>
          <div className="ca-actions">
            {changed ? (
              <button
                disabled={busy}
                onClick={() => {
                  propose(null)
                  display('Source')
                  include(false)
                }}
              >
                Discard
              </button>
            ) : (
              <small>
                {name.startsWith('Installed · ')
                  ? 'Installed'
                  : 'Original project'}
              </small>
            )}
            <button
              onClick={() => handoff('Studio')}
              disabled={!viewing || busy}
            >
              Open Studio ↗
            </button>
            <button
              className={changed ? '' : 'primary'}
              onClick={() => handoff('Preview')}
              disabled={actionBlocked}
            >
              Preview
            </button>
            {changed && (
              <button
                className="primary"
                onClick={() => handoff('Install')}
                disabled={actionBlocked}
              >
                Apply &amp; Install
              </button>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
