import { useEffect, useRef, useState } from 'react'
import { SourceEditor, PackageData, Explorer } from 'patchos/ui'
import { caption, builder, help } from './labels.js'

export default function Studio({ os, input }) {
  const [options, list] = useState([]),
    [name, choose] = useState('Counter')
  const [project, replace] = useState(null),
    [path, select] = useState(builder)
  const [receipt, saveTrace] = useState(),
    [exploring, explore] = useState(false)
  const [bundle, set] = useState(null),
    [wire, toggle] = useState(false)
  const [problem, report] = useState(null),
    [status, note] = useState('Choose a project')
  const [live, auto] = useState(false),
    [dirty, mark] = useState(false)
  const [revision, reset] = useState(0),
    [editing, form] = useState(''),
    [file, rename] = useState('')
  const [key] = useState(
    () => input?.draft?.key ?? 'project/' + crypto.randomUUID(),
  )
  const pending = useRef(null),
    building = useRef(false),
    version = useRef(0)
  const call = (method, data) => os.call('builder', method, data)
  const failed = (e) => note(e.message)
  const clear = () => call('draft', { key }).catch(failed)
  os.useCloseGuard({ dirty, saving: false, discard: clear })
  function load(label, p, recovered = false) {
    version.current++
    pending.current = null
    reset((n) => n + 1)
    choose(label)
    replace(p)
    mark(recovered)
    saveTrace(undefined)
    set(null)
    report(null)
    form('')
    select(Object.keys(p.files)[0] ?? builder)
    toggle(false)
    note(
      recovered
        ? 'Recovered project'
        : 'Edit a source file, then build to preview',
    )
  }
  async function confirmDiscard() {
    if (!dirty) return true
    if (
      !(
        await os.call('dialogs', 'confirm', {
          message: 'Discard your project edits?',
        })
      ).confirmed
    )
      return false
    await clear()
    return true
  }
  async function open(label) {
    if (!(await confirmDiscard())) return
    const next = await call('project', { name: label })
    load(label, next)
  }
  async function init() {
    list(await call('list'))
    if (input?.draft) {
      const { fromAgent, project } = input.draft
      load(fromAgent ? 'Agent copy' : 'Recovered', project, true)
      if (fromAgent) {
        await call('draft', { key, project })
        note('Draft from Coding Agent · ' + fromAgent)
      }
    } else if (input?.bundle)
      load('Copy', (await call('verify', { bundle: input.bundle })).project)
    else await open('Counter')
  }
  useEffect(() => {
    init().catch(failed)
  }, [])
  async function build(next) {
    pending.current = { project: next, id: version.current }
    if (building.current) return
    building.current = true
    while (pending.current) {
      const request = pending.current
      pending.current = null
      note('Compiling…')
      try {
        const result = await call('build', request.project)
        if (request.id === version.current) {
          saveTrace(result.trace)
          set(result.bundle)
          report(result.diagnostic)
          if (result.diagnostic) {
            note(result.diagnostic.message)
            const target = result.diagnostic.file
            if (target && Object.hasOwn(request.project.files, target))
              select(target)
            toggle(false)
          } else
            note(
              'Verified · ' +
                result.bundle.manifest.title +
                ' · ' +
                result.bundle.programs.length +
                (result.bundle.programs.length === 1
                  ? ' program'
                  : ' programs'),
            )
        }
      } catch (e) {
        if (request.id === version.current) failed(e)
      }
    }
    building.current = false
  }
  function change(next) {
    version.current++
    replace(next)
    mark(true)
    note('Edited')
    report(null)
    set(null)
    toggle(false)
    call('draft', { key, project: next }).catch(failed)
    if (live) build(next)
  }
  function edit(text) {
    change(
      path === builder
        ? { ...project, code: text }
        : { ...project, files: { ...project.files, [path]: text } },
    )
  }
  function modify(action) {
    if (
      !file ||
      file === builder ||
      Object.hasOwn(project.files, file) ||
      file.split('/').some((part) => !part || part === '.' || part === '..')
    ) {
      note('Choose a unique module path')
      return
    }
    const files = { ...project.files }
    if (action === 'Rename') delete files[path]
    files[file] =
      action === 'New' ? 'export const value = 1\n' : project.files[path]
    change({ ...project, files })
    select(file)
    form('')
  }
  async function remove() {
    if (
      !(
        await os.call('dialogs', 'confirm', { message: 'Remove ' + path + '?' })
      ).confirmed
    )
      return
    const files = { ...project.files }
    delete files[path]
    change({ ...project, files })
    select(builder)
  }
  async function send(action) {
    const result = await call(action, { bundle })
    if (!result.approved) return note('Cancelled')
    note(
      action === 'install'
        ? 'Installed · ' + bundle.manifest.id
        : 'Preview approved',
    )
  }
  async function download(filename, data) {
    await os.call('launcher', 'download', { name: filename, data })
    note('Exported ' + filename)
    if (filename === 'application.json') {
      await clear()
      mark(false)
    }
  }
  async function read(file) {
    if (!file || !(await confirmDiscard())) return
    const result = await call('verify', {
      bundle: JSON.parse(await file.text()),
    })
    load('Imported', result.project)
    set(result.bundle)
    toggle(true)
    note('Verified · ' + result.bundle.manifest.title)
  }
  const paths = project ? [builder, ...Object.keys(project.files)] : []
  const docs = help.map((pair) => ({
    name: pair[0],
    info: { summary: pair[1] },
  }))
  if (exploring && bundle && receipt)
    return <Explorer os={os} build={receipt} onClose={() => explore(false)} />
  return (
    <div className="page studio">
      <div className="bar">
        <select
          aria-label="Example"
          value={name}
          onChange={(e) => open(e.target.value).catch(failed)}
        >
          {!options.includes(name) && <option>{name}</option>}
          {options.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <button
          disabled={!project}
          className="primary"
          onClick={() => build(project)}
        >
          Build &amp; verify
        </button>
        <button
          aria-pressed={live}
          onClick={() => {
            auto(!live)
            if (!live && project) build(project)
          }}
        >
          Live build
        </button>
        {bundle && receipt && (
          <button onClick={() => explore(true)}>Explore ↗</button>
        )}
        <button disabled={!bundle} onClick={() => toggle(!wire)}>
          {wire ? 'Source' : 'Package IR'}
        </button>
        <i />
        <button
          disabled={!bundle}
          onClick={() => send('preview').catch(failed)}
        >
          Preview
        </button>
        <button
          disabled={!bundle}
          onClick={() => send('install').catch(failed)}
        >
          Install
        </button>
        <button
          disabled={!bundle}
          onClick={() =>
            download('application.json', JSON.stringify(bundle)).catch(failed)
          }
        >
          Export
        </button>
        <label className="button">
          Import
          <input
            hidden
            type="file"
            accept=".json"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f && f.size > os.packageBytes) note('Package too large')
              else read(f).catch(failed)
            }}
          />
        </label>
        <button
          disabled={!project}
          onClick={() =>
            download(
              'application.js',
              '((files)=>{\n' +
                project.code +
                '\n})(' +
                JSON.stringify(project.files) +
                ')',
            ).catch(failed)
          }
        >
          Save JS
        </button>
      </div>
      {project && (
        <div className="splitter fill">
          <nav className="studio-tree">
            <small>{caption}</small>
            {paths.map((p) => (
              <button
                title={p}
                key={p}
                aria-pressed={!wire && path === p}
                onClick={() => {
                  select(p)
                  toggle(false)
                  form('')
                }}
              >
                {p}
              </button>
            ))}
            <div className="studio-actions">
              {['New', 'Rename'].map((a) => (
                <button
                  key={a}
                  disabled={a === 'Rename' && path === builder}
                  onClick={() => {
                    form(a)
                    rename(a === 'New' ? '' : path)
                  }}
                >
                  {a}
                </button>
              ))}
              <button
                disabled={path === builder}
                onClick={() => remove().catch(failed)}
              >
                Remove
              </button>
            </div>
            {editing && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  modify(editing)
                }}
              >
                <input
                  autoFocus
                  aria-label="File path"
                  placeholder="module.js"
                  value={file}
                  onChange={(e) => rename(e.target.value)}
                />
                <button>Apply</button>
                <button type="button" onClick={() => form('')}>
                  Cancel
                </button>
              </form>
            )}
            <i />
            <small>CTK / MODULES</small>
            <p>
              Ctrl + Space · Complete
              <br />
              Hover a symbol for help.
            </p>
          </nav>
          <div className="page fill">
            <div className="bar">
              <strong>{wire ? 'Package IR' : path}</strong>
              <i />
              <small>
                {dirty ? 'Edited · ' : ''}
                {paths.length} files
              </small>
            </div>
            <div className="fill" hidden={wire}>
              <SourceEditor
                key={revision}
                path={path}
                builder={builder}
                project={project}
                edit={edit}
                docs={docs}
                diagnostic={problem}
              />
            </div>
            {wire && bundle && (
              <div className="fill">
                <PackageData bundle={bundle} />
              </div>
            )}
          </div>
        </div>
      )}
      <output className={problem ? 'diagnostic' : ''}>
        {problem?.file ? problem.file + ' · ' : ''}
        {status}
      </output>
    </div>
  )
}
