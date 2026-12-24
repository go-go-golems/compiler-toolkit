import { useState } from 'react'

export default function Draft({ os }) {
  const [text, edit] = useState('one two')
  const [status, note] = useState('Save a revision, then choose a Proof reader.')
  const [ids, list] = useState([])
  const [revision, saved] = useState(0)
  const [busy, wait] = useState(false)
  async function run(method, data) {
    wait(true)
    try {
      const result = await os.call('review', method, data)
      if (method === 'save') {
        saved(result.revision)
        note('Saved revision ' + result.revision)
      } else if (method === 'readers') {
        list(result)
        note(result.length ? 'Choose a waiting reader.' : 'Open Proof or refresh the list.')
      } else {
        list([])
        note(method === 'share' ? 'Shared with reader ' + result.id : 'Access revoked')
      }
    } catch (e) { note(String(e)) }
    finally { wait(false) }
  }
  return <div className="page">
    <div className="bar">
      <button className="primary" disabled={busy} onClick={() => run('save', { text })}>Save revision</button>
      <button disabled={busy || !revision} onClick={() => run('readers', {})}>Find readers</button>
      <button disabled={busy || !revision} onClick={() => run('revoke', {})}>Revoke all</button>
    </div>
    {ids.length > 0 && <div className="bar">{ids.map(id => <button key={id} disabled={busy} onClick={() => run('share', { id })}>Share with {id}</button>)}</div>}
    <div style={{padding: 16}}><textarea aria-label="Draft text" style={{ width: '100%', height: 180, padding: 12 }}
      value={text} onChange={e => edit(e.target.value)} />
    <p>{status}</p>
    <small>Shares follow saved revisions. Closing Draft ends access.</small></div>
  </div>
}
