import { useState, useRef, useEffect } from 'react'
import { useFiles, TextEditor, Preview } from 'patchos/ui'

export default function Document({ os, input }) {
  const entries = useFiles(os),
    markdown = mode === 'md'
  const [file, set] = useState(null),
    [text, write] = useState(''),
    [name, rename] = useState(markdown ? 'Note.md' : 'Code.js'),
    [status, note] = useState('New document'),
    [preview, toggle] = useState(markdown),
    [ready, loaded] = useState(0)
  const [dirty, mark] = useState(false),
    [conflict, stale] = useState(false)
  const editor = useRef(null),
    busy = useRef(false),
    generation = useRef(0)
  const [key] = useState(
    () => input?.draft?.key ?? 'draft/' + crypto.randomUUID(),
  )
  const clear = () =>
    os.call('journal', 'draft', { key }).catch((e) => note(String(e)))
  const [saving, setSaving] = useState(false)
  function change(s) {
    os.call('journal', 'draft', { key, value: { name, text: s, mode } }).catch(
      () => note('Recovery unavailable · save now'),
    )
    generation.current++
    mark(true)
    note('Edited')
    write(s)
  }
  async function read(id) {
    try {
      const n = await os.call('files', 'read', { id })
      if (n.blob.size > 2097152) throw Error('Text file exceeds editor budget')
      const content = await n.blob.text()
      set(n)
      rename(n.name)
      clear()
      write(content)
      mark(false)
      stale(false)
      loaded((x) => x + 1)
      note('Saved · r' + n.contentRev)
    } catch (e) {
      note(String(e))
    }
  }
  useEffect(() => {
    if (input?.draft) {
      const d = input.draft
      rename(d.name)
      write(d.text)
      loaded(1)
      mark(true)
      note('Recovered draft · save as a new file')
    } else if (input) read(input.id)
    else loaded(1)
  }, [])
  os.useCloseGuard({ saving, dirty, discard: clear })
  const base =
    file?.parent ?? (os.directory === 'root' ? 'Documents' : os.directory)
  async function save(copy = false) {
    if (busy.current) return
    const version = generation.current
    busy.current = true
    setSaving(true)
    try {
      const n = await os.call('files', file && !copy ? 'write' : 'createFile', {
        id: file?.id,
        parent: base,
        expectedRev: file?.contentRev,
        text,
        name: copy ? 'Copy ' + Date.now() + ' ' + name : name,
      })
      set(n)
      rename(n.name)
      stale(false)
      if (version === generation.current) {
        clear()
        mark(false)
        note('Saved · r' + n.contentRev)
      }
    } catch (e) {
      note(String(e))
      stale(true)
    } finally {
      busy.current = false
      setSaving(false)
    }
  }
  useEffect(() => {
    if (file && dirty && !saving && !conflict) {
      const timer = setTimeout(() => save(), 800)
      return () => clearTimeout(timer)
    }
  }, [text, dirty, saving, conflict, file])
  const insert = (s) =>
    editor.current?.dispatch(editor.current.state.replaceSelection(s))
  const transform = async () => {
    const next = await os.call('documents', 'transform', {
      text,
      program: { wire: { prefix: '> ' } },
    })
    if (text === editor.current?.state.doc.toString())
      editor.current.dispatch({
        changes: { from: 0, to: text.length, insert: next },
      })
  }
  return (
    <div
      className="page"
      onKeyDown={(e) => {
        if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          save()
        }
      }}
    >
      <div className="bar">
        <input
          aria-label="Document name"
          readOnly={!!file}
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
        <button
          disabled={saving || conflict || !ready}
          className="primary"
          onClick={() => save()}
        >
          Save
        </button>
        <button onClick={() => save(true)}>Save copy</button>
        {file && (
          <button
            disabled={saving}
            onClick={async () => {
              if (
                !dirty ||
                (
                  await os.call('dialogs', 'confirm', {
                    message: 'Reload saved revision?',
                  })
                ).confirmed
              )
                read(file.id)
            }}
          >
            Reload
          </button>
        )}
        <button onClick={() => transform().catch((e) => note(String(e)))}>
          Quote lines
        </button>
        <button
          title="Copy selection or document to the desktop clipboard"
          onClick={() => {
            const r = editor.current?.state.selection.main
            os.call('clipboard', 'writeText', {
              text: r && !r.empty ? text.slice(r.from, r.to) : text,
            })
              .then(() => note('Copied'))
              .catch((e) => note(String(e)))
          }}
        >
          Copy
        </button>
        <button
          onClick={() =>
            os
              .call('clipboard', 'readText', {})
              .then((r) => insert(r.text))
              .catch((e) => note(String(e)))
          }
        >
          Paste
        </button>
        <button aria-pressed={preview} onClick={() => toggle(!preview)}>
          Preview
        </button>
        {markdown && (
          <select
            value=""
            aria-label="Insert image"
            onChange={(e) =>
              insert(
                '![' +
                  e.target.value +
                  '](../Pictures/' +
                  encodeURIComponent(e.target.value) +
                  ')',
              )
            }
          >
            <option value="">Insert image</option>
            {entries
              .filter((n) => n.parent === 'Pictures' && n.mime === 'image/png')
              .map((n) => (
                <option key={n.id}>{n.name}</option>
              ))}
          </select>
        )}
      </div>
      <div className="splitter fill">
        {!!ready && (
          <TextEditor
            key={ready}
            initial={text}
            name={name}
            editor={editor}
            change={change}
          />
        )}
        {preview && (
          <Preview
            ctx={os}
            base={base}
            text={text}
            navigate={(path) =>
              os
                .call('launcher', 'open', { title: 'Browser', path, base })
                .catch((e) => note(String(e)))
            }
          />
        )}
      </div>
      <output>
        {saving ? 'Saving…' : status} · {text.length} characters{' '}
        {entries.find((n) => n.id === file?.id)?.contentRev > file?.contentRev
          ? ' · Newer revision on disk'
          : ''}
      </output>
    </div>
  )
}
