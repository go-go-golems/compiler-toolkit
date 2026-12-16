import { useState, useEffect } from 'react'
import { useFiles } from 'patchos/ui'

export default function Viewer({ os, input }) {
  const nodes = useFiles(os).filter((n) => n.mime.startsWith('image/'))
  const [id, set] = useState(input?.id),
    [url, show] = useState(''),
    [error, note] = useState(''),
    [zoom, scale] = useState(0)
  const file = nodes.find((x) => x.id === id) ?? nodes[0]
  useEffect(() => {
    let live = true
    let u = ''
    show('')
    note('')
    if (file)
      os.call('files', 'read', { id: file.id })
        .then((n) => {
          if (live) show((u = URL.createObjectURL(n.blob)))
        })
        .catch((e) => {
          if (live) note(String(e))
        })
    return () => {
      live = false
      URL.revokeObjectURL(u)
    }
  }, [file?.id, file?.contentRev])
  return (
    <div className="page">
      <div className="bar">
        <select
          aria-label="Image"
          value={file?.id}
          onChange={(e) => set(e.target.value)}
        >
          {nodes.map((n) => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </select>
        {[0, 1, 2].map((z) => (
          <button key={z} onClick={() => scale(z)}>
            {z ? z * 100 + '%' : 'Fit'}
          </button>
        ))}
        <i />
        <button
          disabled={!file}
          onClick={() =>
            os
              .call('launcher', 'open', { title: 'Paint', id: file.id })
              .catch((e) => note(String(e)))
          }
        >
          Edit in Paint
        </button>
      </div>
      <div className="fill board">
        {url ? (
          <img
            style={
              zoom ? { maxWidth: 'none', maxHeight: 'none', zoom } : undefined
            }
            src={url}
          />
        ) : (
          error || 'Save a drawing in Paint or import an image in Files.'
        )}
      </div>
    </div>
  )
}
