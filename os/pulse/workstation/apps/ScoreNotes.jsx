import { useEffect, useState } from 'react'

export default function ScoreNotes({ os }) {
  const [project, setProject] = useState(null)
  const [name, rename] = useState('Morning')
  const [copies, list] = useState([])
  const [limits, setLimits] = useState({})
  const [text, edit] = useState('')
  const [answer, show] = useState('')
  const [busy, wait] = useState(false)
  const [status, note] = useState('Opening Synth Studio source…')
  const actor = (method, data = {}) => os.call('backend', method, data)
  const member = limits.live && !limits.guest

  function read(p) {
    setProject(p)
    const start = Math.max(0, p.code.indexOf('const pattern'))
    const end = p.code.indexOf('publish(', start)
    edit(p.code.slice(start, end > start ? end : undefined).trim())
    show('')
  }
  async function run(action) {
    wait(true)
    try {
      await action()
    } catch (e) {
      note(e.message)
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    run(async () => {
      read(await os.call('builder', 'project', { name: 'Synth Studio' }))
      const info = await os.call('llm', 'limits')
      setLimits(info)
      if (info.live && !info.guest) list(await actor('listProjects'))
      note(
        !info.live
          ? 'Open the live Slop app for model calls and cloud copies.'
          : info.guest
            ? 'Sign in for model calls and cloud copies.'
            : !info.available
              ? 'Check model access and remaining budget.'
              : 'Ready · Synth Studio',
      )
    })
  }, [])
  async function save() {
    const saved = await actor('saveProject', { name, project })
    list(await actor('listProjects'))
    note('Saved ' + saved.name + ' · revision ' + saved.revision)
  }
  async function load(key) {
    const saved = await actor('loadProject', { name: key })
    rename(key)
    read(saved.project)
    note('Loaded ' + key + ' · revision ' + saved.revision)
  }
  async function ask(json) {
    note('Generating…')
    const result = await os.call('llm', json ? 'json' : 'generate', {
      prompt: json
        ? 'Give this score topic tags. Return only a JSON array of strings like ["bass","swing"].'
        : 'Describe the rhythm of this score in one paragraph.',
      context: text,
    })
    if (
      json &&
      (!Array.isArray(result) || !result.every((x) => typeof x === 'string'))
    )
      throw Error('Expected text tags')
    show(json ? result.join(' · ') : result.text)
    note(
      json
        ? 'Tags'
        : (result.modelApplied || result.modelTierApplied || 'Model') +
            (result.truncated ? ' · truncated' : ' · complete'),
    )
  }
  return (
    <div className="score-notes">
      <div className="line">
        <strong>Score excerpt</strong>
        <i />
        {limits.guest && (
          <button onClick={() => run(() => os.call('llm', 'signIn'))}>
            Sign in
          </button>
        )}
      </div>
      <small>Edit the excerpt to select what you send to the model.</small>
      <textarea
        aria-label="Score excerpt"
        spellCheck={false}
        value={text}
        onChange={(e) => edit(e.target.value)}
      />
      <div className="line">
        <button
          className="primary"
          disabled={!limits.available || busy || !text.trim()}
          onClick={() => run(() => ask(false))}
        >
          Describe rhythm
        </button>
        <button
          disabled={!limits.available || busy || !text.trim()}
          onClick={() => run(() => ask(true))}
        >
          Suggest tags
        </button>
      </div>
      {answer && <pre>{answer}</pre>}
      <strong>Project copies</strong>
      <small>
        Save the original project source to your Slop account. The excerpt stays
        local until sent.
      </small>
      <div className="line">
        <input
          aria-label="Copy name"
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
        <button
          disabled={!member || busy || !project || !name}
          onClick={() => run(save)}
        >
          {copies.some((c) => c.name === name) ? 'Replace copy' : 'Save copy'}
        </button>
      </div>
      <div className="line">
        {copies.map((c) => (
          <button
            key={c.name}
            disabled={busy}
            onClick={() => run(() => load(c.name))}
          >
            {c.name} · r{c.revision}
          </button>
        ))}
      </div>
      <output>{status}</output>
    </div>
  )
}
