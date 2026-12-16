import { useState } from 'react'
import { useFiles, association } from 'patchos/ui'

export default function Files({ os, input }) {
  const nodes = useFiles(os)
  const [parent, go] = useState(input?.id ?? os.directory),
    [selected, select] = useState(''),
    [search, filter] = useState(''),
    [message, note] = useState('Double-click to open'),
    [trash, removed] = useState([])
  const [action, setAction] = useState(''),
    [name, rename] = useState('')
  const folders = [
    { id: os.directory, name: 'Home', parent: '' },
    ...nodes.filter((n) => n.kind === 'directory'),
  ]
  const current = folders.find((n) => n.id === parent)
  const rows = (
    parent === 'trash'
      ? trash
      : search
        ? nodes
        : nodes.filter((n) => n.parent === parent)
  )
    .filter((n) => n.name.toLowerCase().includes(search.toLowerCase()))
    .sort(
      (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name),
    )
  const item = rows.find((n) => n.id === selected)
  const visit = (id) => {
    go(id)
    select('')
    filter('')
    setAction('')
    if (id === 'trash')
      os.call('files', 'list', { trash: true })
        .then((x) => removed(x.rows))
        .catch((e) => note(String(e)))
  }
  function open(n, title = association(n)) {
    if (n.kind === 'directory') return visit(n.id)
    os.call('launcher', 'open', { title, id: n.id }).catch((e) =>
      note(String(e)),
    )
  }
  async function perform(method, x = {}) {
    try {
      if (method === 'export') {
        await os.call('launcher', 'export', { id: item.id })
        return
      }
      const n = await os.call('files', method, {
        parent,
        id: item?.id,
        expectedMetaRev: item?.metaRev,
        name,
        ...x,
      })
      note(method + ' · ' + n.name)
      setAction('')
      select(n.id)
      if (parent === 'trash') visit('trash')
    } catch (e) {
      note(String(e))
    }
  }
  const edit = (a, value = '') => {
    setAction(a)
    rename(value)
  }
  return (
    <div className="page">
      <div className="bar">
        <button
          disabled={!current?.parent}
          onClick={() => visit(current.parent)}
        >
          ↑
        </button>
        <strong>{current?.name ?? 'Trash'}</strong>
        <i />
        {current && (
          <>
            <button
              className="primary"
              onClick={() => edit('createFile', 'Untitled.md')}
            >
              + File
            </button>
            <button onClick={() => edit('mkdir')}>+ Folder</button>
            <label className="button">
              Import
              <input
                type="file"
                hidden
                multiple
                onChange={async (e) => {
                  for (const blob of Array.from(e.target.files ?? []))
                    await perform('createFile', { blob, name: blob.name })
                }}
              />
            </label>
          </>
        )}
        <input
          type="search"
          placeholder="Search workspace"
          value={search}
          onChange={(e) => filter(e.target.value)}
        />
      </div>
      {action && (
        <form
          className="bar"
          onSubmit={(e) => {
            e.preventDefault()
            perform(action)
          }}
        >
          <input
            aria-label="Name"
            autoFocus
            onFocus={(e) => e.target.select()}
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
          <button className="primary">Confirm</button>
          <button type="button" onClick={() => setAction('')}>
            Cancel
          </button>
        </form>
      )}
      <div className="splitter fill">
        <nav className="places">
          <small>LOCATIONS</small>
          {[...folders, { id: 'trash', name: 'Trash' }].map((n) => (
            <button
              key={n.id}
              aria-pressed={n.id === parent}
              onClick={() => visit(n.id)}
            >
              {n.name}
            </button>
          ))}
        </nav>
        <div className="fill">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>Size</th>
                <th>Rev</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((n) => (
                <tr
                  key={n.id}
                  className={n === item ? 'selected' : ''}
                  onClick={() => select(n.id)}
                  onDoubleClick={() => current && open(n)}
                >
                  <td>
                    <button
                      className="plain"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && current) open(n)
                      }}
                    >
                      <b>{n.kind === 'file' ? '▧' : '▰'}</b> {n.name}
                    </button>
                  </td>
                  <td>{n.mime || 'Folder'}</td>
                  <td>{n.kind === 'file' ? n.size + ' B' : '—'}</td>
                  <td>{n.contentRev}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="empty">No files here</p>}
        </div>
      </div>
      {item && (
        <div className="bar">
          {current ? (
            <>
              <button onClick={() => open(item)}>Open</button>
              {item.kind === 'file' && (
                <>
                  <select
                    aria-label="Open with"
                    value=""
                    onChange={(e) => open(item, e.target.value)}
                  >
                    <option value="" disabled>
                      Open with
                    </option>
                    {[
                      'Markdown',
                      'Code Editor',
                      'Image Viewer',
                      'Paint',
                      'Browser',
                      'Music Player',
                    ].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                  <button onClick={() => perform('export')}>Export</button>
                </>
              )}
              <button onClick={() => edit('rename', item.name)}>Rename</button>
              <select
                value=""
                aria-label="Move to"
                onChange={(e) => perform('move', { to: e.target.value })}
              >
                <option value="" disabled>
                  Move to…
                </option>
                {folders
                  .filter((n) => n.id !== item.parent)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name}
                    </option>
                  ))}
              </select>
              <button onClick={() => perform('trash')}>Trash</button>
            </>
          ) : (
            <button onClick={() => perform('restore')}>Restore</button>
          )}
        </div>
      )}
      <output>
        {rows.length} entries · {message}
      </output>
    </div>
  )
}
