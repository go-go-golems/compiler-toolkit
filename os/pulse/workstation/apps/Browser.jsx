import { useState, useEffect } from 'react'
import { Preview } from 'patchos/ui'
const start = 'patch://help/start'
export default function Browser({ os, input }) {
  const [stack, change] = useState([
      { path: input?.path ?? start, base: input?.base ?? 'root' },
    ]),
    [at, go] = useState(0),
    [address, set] = useState(''),
    [page, show] = useState({}),
    [marks, bookmark] = useState([])
  const report = (e) => show({ text: e.message, plain: true })
  useEffect(() => {
    os.call('journal', 'bookmarks', {}).then(bookmark).catch(report)
  }, [])
  const current = stack[at]
  function visit(path, base = 'root') {
    change([...stack.slice(0, at + 1), { path, base }])
    go(at + 1)
  }
  useEffect(() => {
    const { path, base = 'root' } = current
    set(path)
    let epoch = 0
    const load = () => os.call('hypertext', 'open', { path, base })
    function update() {
      const i = ++epoch
      load()
        .then((v) => {
          if (epoch === i) show(v)
        })
        .catch((e) => {
          if (epoch === i) show({ text: e.message, plain: true })
        })
    }
    update()
    const off = os.watch('files', 'watch', update)
    return () => {
      epoch++
      off()
    }
  }, [current])
  return (
    <div className="page">
      <form
        className="bar"
        onSubmit={(e) => {
          e.preventDefault()
          visit(address)
        }}
      >
        <button type="button" disabled={!at} onClick={() => go(at - 1)}>
          ←
        </button>
        <button
          type="button"
          disabled={at === stack.length - 1}
          onClick={() => go(at + 1)}
        >
          →
        </button>
        <input
          aria-label="Location"
          style={{ flex: 1, maxWidth: 'none' }}
          value={address}
          onChange={(e) => set(e.target.value)}
        />
        <button>Go</button>
        <button
          type="button"
          aria-label="Bookmark"
          aria-pressed={marks.some(
            (m) => m.path === current.path && m.base === current.base,
          )}
          onClick={() => {
            const same = (m) =>
              m.path === current.path && m.base === current.base
            const items = marks.some(same)
              ? marks.filter((m) => !same(m))
              : [...marks, current]
            bookmark(items)
            os.call('journal', 'bookmarks', { items }).catch(report)
          }}
        >
          ☆
        </button>
      </form>
      <div className="bar">
        <button onClick={() => visit(start)}>Home</button>
        {marks.map((m, i) => (
          <button key={i} onClick={() => visit(m.path, m.base)}>
            {m.path.split('/').pop()}
          </button>
        ))}
      </div>
      {page.external ? (
        <p>
          External site ·{' '}
          <a href={page.external} target="_blank" rel="noopener noreferrer">
            Open {page.external} ↗
          </a>
        </p>
      ) : page.image ? (
        <button
          onClick={() =>
            os
              .call('launcher', 'open', {
                title: 'Image Viewer',
                id: page.image.id,
              })
              .catch(report)
          }
        >
          View {page.image.name}
        </button>
      ) : page.plain ? (
        <pre className="fill">{page.text}</pre>
      ) : (
        <Preview
          ctx={os}
          text={page.text ?? ''}
          base={page.base ?? 'root'}
          navigate={(p) => visit(p, page.base)}
        />
      )}
    </div>
  )
}
