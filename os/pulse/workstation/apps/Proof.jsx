import { useEffect, useState } from 'react'

export default function Proof({ os }) {
  const [id, setID] = useState(0)
  const [text, show] = useState('')
  const [status, note] = useState('Joining…')
  const [busy, wait] = useState(false)
  useEffect(() => {
    os.call('review', 'join', {}).then(r => {
      setID(r.id)
      note('Ask the writer to share with this reader.')
    }).catch(e => note(String(e)))
  }, [])
  async function refresh() {
    wait(true)
    try {
      const r = await os.call('review', 'refresh', {})
      let words = 0, inside = false
      for (const ch of r.text) {
        if (!ch.trim()) inside = false
        else if (!inside) { words++; inside = true }
      }
      show(r.text)
      note('Revision ' + r.revision + ' · ' + words + ' words')
    } catch (e) {
      show('')
      note(String(e))
    } finally { wait(false) }
  }
  return <div className="page">
    <div className="bar"><b>Reader {id}</b>
      <button className="primary" disabled={busy || !id} onClick={refresh}>Refresh draft</button>
    </div>
    <div style={{padding: 16}}><b>{status}</b>
    <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: 12, minHeight: 110, border: '1px solid var(--line)' }}>{text}</pre>
    <small>This is the last copy read. Refresh to check access and see changes.</small></div>
  </div>
}
