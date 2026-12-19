import { useState, useEffect, useRef } from 'react'
import { Code, Editor, Explorer, dump, parse, yamlMode } from 'patchos/ui'

function API({ spec }) {
  return (
    <div className="sl-doc">
      {spec.programs.map((p) => (
        <section key={p.name}>
          <small>PROGRAM · {p.dialect}</small>
          <h3>
            {p.entry.name}({p.entry.args.join(', ')}) → {p.entry.returns}
          </h3>
          <p>{p.doc?.summary}</p>
          <Code
            value={{
              frontends: p.languages,
              imports: p.imports,
              limits: p.limits,
            }}
          />
        </section>
      ))}
      {spec.events.map((e) => (
        <section key={e.name}>
          <small>EVENT</small>
          <h3>{e.name}</h3>
          {e.payload}
        </section>
      ))}
      {spec.methods.map((m) => (
        <section key={m.name}>
          <small className={spec.granted.includes(m.name) ? 'sl-good' : ''}>
            {spec.granted.includes(m.name) ? 'GRANTED' : 'PUBLIC'}
          </small>
          <h3>
            {m.name}
            {m.input ? '(' + m.input + ')' : ''}
            {m.output ? ' → ' + m.output : ''}
          </h3>
          {m.doc?.summary && <p>{m.doc.summary}</p>}
        </section>
      ))}
    </div>
  )
}
function Plan({ preview }) {
  if (!preview)
    return (
      <p className="sl-empty">
        Simulate the current input to see its execution plan.
      </p>
    )
  const p = preview.plan
  return (
    <div className="sl-plan">
      <small>
        SIMULATION #{preview.id} · {preview.ms.toFixed(1)} ms
      </small>
      {p.order ? (
        <div>
          <h3>
            {p.order.length} dispatches · {p.everyMs} ms apart
          </h3>
          <small>
            Wasm · {p.wasm.bytes} B · {p.wasm.calls} selector calls
          </small>
          {p.order.map((task, i) => (
            <div className="sl-task" key={task}>
              <em>{i + 1}</em>
              <b>{task}</b>
              <small>+{(i + 1) * p.everyMs} ms</small>
            </div>
          ))}
        </div>
      ) : (
        <div>
          <h3>
            {p.events.length} notes · {p.seconds.toFixed(2)} s
          </h3>
          <div className="sl-roll">
            {p.events.map((e, i) => (
              <span
                key={i}
                title={e.hz.toFixed(1) + ' Hz'}
                style={{
                  left: e.start * 100 + '%',
                  width: e.length * 100 + '%',
                  bottom: ((69 + 12 * Math.log2(e.hz / 440)) / 128) * 92 + '%',
                }}
              />
            ))}
          </div>
          {p.events.map((e, i) => (
            <div className="sl-task" key={i}>
              <em>{i + 1}</em>
              <b>{e.hz.toFixed(1)} Hz</b>
              <small>
                {e.wave} · {(e.start * p.seconds).toFixed(2)} s
              </small>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Workbench({ os, service }) {
  const spec = service.describe()
  const slot = spec.programs[0]
  const examples = service.examples()
  const target = service.program(slot.name)
  const [choice, pick] = useState(0),
    [source, edit] = useState(''),
    [input, change] = useState('')
  const [params, tune] = useState({}),
    [compiled, save] = useState(null),
    [preview, show] = useState(null)
  const [live, attach] = useState(null),
    [runtime, read] = useState(null)
  const [tab, select] = useState('Plan'),
    [exploring, explore] = useState(false)
  const [status, say] = useState(''),
    [busy, wait] = useState(false)
  const revision = useRef(0)
  const preset = examples[choice]
  const js = preset.language === 'javascript'
  const isPolicy = slot.dialect === 'ctk-js/1'
  function invalidate(code) {
    revision.current++
    if (code) save(null)
    show(null)
    say(
      code
        ? 'Source changed · compile to inspect'
        : 'Input changed · simulate again',
    )
  }
  function choose(i) {
    const ex = examples[i]
    invalidate(true)
    pick(i)
    edit(typeof ex.source === 'string' ? ex.source : dump(ex.source))
    change(dump(ex.input))
    tune(Object.fromEntries((ex.params ?? []).map((x) => [x.key, x.value])))
    select('Plan')
    say('Ready to compile · ' + ex.language + ' → ' + slot.dialect)
  }
  async function refresh(handle) {
    if (!handle) return
    const profile = await handle.profile()
    const events = await handle.events()
    read({
      profile: {
        ...profile,
        simulationMs: Number(profile.simulationMs.toFixed(2)),
      },
      events,
    })
  }
  useEffect(() => {
    choose(0)
    target
      .active()
      .then((a) => {
        attach(a)
        return refresh(a)
      })
      .catch((e) => say(String(e)))
  }, [])
  useEffect(() => {
    if (!live || !isPolicy) return
    return os.watch('schedulerEvents', 'scheduled', () =>
      refresh(live).catch((e) => say(String(e))),
    )
  }, [live])
  async function run(action) {
    if (busy) return
    const n = revision.current
    wait(true)
    try {
      if (action === 'compile' || action === 'simulate') {
        let b = compiled
        if (action === 'compile' || !b) {
          const data = js ? source : parse(source, { maxAliasCount: 0 })
          const draft = target
            .source(preset.language, data)
            .doc({ title: preset.title })
          for (const s of preset.params ?? [])
            draft.param(s.key, (x) =>
              x.slider(s.min, s.max, s.step, s.value).doc(s.doc ?? {}),
            )
          b = await draft.compile()
          if (n !== revision.current) return
          save(b.ok ? b : null)
          show(null)
          if (!b.ok) {
            say(b.diagnostics().join(' · '))
            return
          }
          say('Build #' + b.id + ' · ' + b.ir().dialect)
          select('IR')
        }
        if (action === 'simulate') {
          const data = parse(input, { maxAliasCount: 0 })
          const next = await b.simulate({
            ...data,
            params: { ...data.params, ...params },
          })
          if (n !== revision.current) return
          show(next)
          select('Plan')
          say('Simulated build #' + b.id + ' · no live changes')
        }
      } else if (action === 'install') {
        const handle = live
          ? await live.replace(preview)
          : await preview.review().install()
        attach(handle)
        select('Runtime')
        say('Installed #' + handle.id + ' · build #' + compiled.id)
        await refresh(handle)
      } else if (action === 'unload') {
        await live.unload()
        attach(null)
        read(null)
        say('Unloaded #' + live.id)
        select('Plan')
      } else await refresh(live)
    } catch (e) {
      say(String(e))
    } finally {
      wait(false)
    }
  }
  if (exploring)
    return (
      <Explorer
        os={os}
        service={spec.name}
        build={compiled.id}
        initial={{ fn: 'select' }}
        onClose={() => explore(false)}
      />
    )
  const docs = service
    .complete()
    .map((x) => ({ name: x.name, info: x.doc ?? {} }))
  docs.push({ name: slot.entry.name, info: slot.doc })
  for (const name of slot.imports)
    docs.push({
      name: name.split('.').pop(),
      info: { summary: name + ' · ' + slot.entry.returns },
    })
  for (const p of preset.params ?? []) docs.push({ name: p.key, info: p.doc })
  return (
    <div className="sl-work page">
      <div className="sl-top line">
        <b>
          {spec.name}.{slot.name}
        </b>
        <small>{slot.dialect}</small>
        <i />
        {live && <small className="sl-good">● #{live.id}</small>}
        <button disabled={busy} onClick={() => run('compile')}>
          Compile
        </button>
        <button
          disabled={busy}
          className={preview ? '' : 'primary'}
          onClick={() => run('simulate')}
        >
          Simulate
        </button>
        <button
          disabled={!preview || busy}
          className={preview ? 'primary' : ''}
          onClick={() => run('install')}
        >
          {live ? 'Replace…' : 'Install…'}
        </button>
        {live && (
          <button disabled={busy} onClick={() => run('unload')}>
            Unload
          </button>
        )}
      </div>
      <div className="sl-columns fill">
        <div className="page sl-input">
          <div className="line sl-head">
            <select
              aria-label="Program example"
              value={choice}
              disabled={busy}
              onChange={(e) => choose(Number(e.target.value))}
            >
              {examples.map((e, i) => (
                <option key={i} value={i}>
                  {e.title}
                </option>
              ))}
            </select>
            <i />
            <small>{preset.language}</small>
          </div>
          <div className="editor">
            <Editor
              key={choice}
              label="Program source"
              js={js}
              language={js ? undefined : yamlMode}
              text={source}
              edit={(s) => {
                edit(s)
                invalidate(true)
              }}
              docs={docs}
              sites={{}}
              pick={() => {}}
            />
          </div>
          {(preset.params ?? []).map((p) => (
            <label className="sl-slider" key={p.key} title={p.doc?.summary}>
              {p.doc?.title ?? p.key}
              <input
                type="range"
                aria-label={p.key}
                min={p.min}
                max={p.max}
                step={p.step}
                value={params[p.key] ?? p.value}
                onChange={(e) => {
                  tune({ ...params, [p.key]: Number(e.target.value) })
                  invalidate(false)
                }}
              />
              <b>{params[p.key] ?? p.value}</b>
            </label>
          ))}
          <div className="sl-head line">
            <b>Simulation input</b>
            <i />
            <small>YAML</small>
          </div>
          <div className="editor">
            <Editor
              key={'input' + choice}
              label="Simulation input"
              language={yamlMode}
              text={input}
              edit={(s) => {
                change(s)
                invalidate(false)
              }}
              docs={[]}
              sites={{}}
              pick={() => {}}
            />
          </div>
        </div>
        <div className="page sl-right">
          <div className="line sl-head">
            {['Plan', 'IR', 'Runtime', 'API'].map((t) => (
              <button
                key={t}
                aria-pressed={t === tab}
                onClick={() => select(t)}
              >
                {t}
              </button>
            ))}
            <i />
            {compiled && isPolicy && (
              <button onClick={() => explore(true)}>Explore ↗</button>
            )}
          </div>
          <div className="fill page">
            {tab === 'API' ? (
              <API spec={spec} />
            ) : tab === 'IR' ? (
              compiled ? (
                <Code value={compiled.ir()} />
              ) : (
                <p className="sl-empty">
                  Compile this source to inspect its IR.
                </p>
              )
            ) : tab === 'Runtime' ? (
              live ? (
                <div className="page">
                  <div className="sl-head line">
                    <b>Instance #{live.id}</b>
                    <i />
                    <button disabled={busy} onClick={() => run('refresh')}>
                      Refresh
                    </button>
                  </div>
                  <Code value={runtime} />
                </div>
              ) : (
                <p className="sl-empty">
                  Install a reviewed simulation to see counters and events.
                </p>
              )
            ) : (
              <>
                <Plan preview={preview} />
                <div className="sl-help">
                  <small>ENTRY POINT</small>
                  <h3>
                    {slot.entry.name}({slot.entry.args.join(', ')}) →{' '}
                    {slot.entry.returns}
                  </h3>
                  {slot.doc.summary}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <output>{busy ? 'Working…' : status}</output>
    </div>
  )
}

export default function ServiceLab({ os }) {
  const [rows, set] = useState([]),
    [current, open] = useState(null),
    [filter, search] = useState(''),
    [error, fail] = useState('')
  const revision = useRef(0)
  async function choose(name) {
    const n = ++revision.current
    try {
      const service = await os.service(name)
      if (n !== revision.current) return
      open(service)
      fail('')
    } catch (e) {
      fail(String(e))
    }
  }
  async function load() {
    try {
      const list = await os.services.list()
      set(list)
      const name = current?.describe().name
      await choose(list.some((x) => x.name === name) ? name : 'scheduler')
    } catch (e) {
      fail(String(e))
    }
  }
  useEffect(() => {
    load()
  }, [])
  const spec = current?.describe()
  const found = rows.filter((x) => x.name.includes(filter.toLowerCase()))
  return (
    <div className="sl-shell">
      <div className="sl-sidebar page">
        <div className="line">
          <b>Services · {rows.length}</b>
          <i />
          <button aria-label="Refresh services" onClick={load}>
            ↻
          </button>
        </div>
        <input
          aria-label="Find service"
          placeholder="Find service…"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <div className="fill">
          {['Programs', 'Methods'].map((group, i) => (
            <div key={i}>
              <small>{group}</small>
              {found
                .filter((x) =>
                  i ? x.programs.length === 0 : x.programs.length > 0,
                )
                .map((row) => (
                  <button
                    className="line"
                    key={row.name}
                    aria-label={row.name}
                    aria-pressed={row.name === spec?.name}
                    onClick={() => choose(row.name)}
                  >
                    {row.name}
                    <i />
                    {row.methods.length}
                  </button>
                ))}
            </div>
          ))}
        </div>
      </div>
      {error ? (
        <p>{error}</p>
      ) : (
        spec &&
        (spec.programs.length ? (
          <Workbench key={spec.name} os={os} service={current} />
        ) : (
          <div className="page">
            <div className="sl-top line">
              <b>{spec.doc?.title ?? spec.name}</b>
              <i />
              <small>{spec.granted.length} granted</small>
            </div>
            {spec.doc?.summary && (
              <p className="sl-empty">{spec.doc.summary}</p>
            )}
            <API spec={spec} />
          </div>
        ))
      )}
    </div>
  )
}
