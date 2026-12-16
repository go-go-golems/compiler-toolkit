import { useState } from 'react'
import { useFiles } from 'patchos/ui'
export default function Settings({ os }) {
  const nodes = useFiles(os),
    [msg, say] = useState('')
  async function save() {
    try {
      say('Hashing files…')
      const data = await os.call('workspace', 'export')
      await os.call('launcher', 'download', { name: 'PatchOS.workspace', data })
      say('Exported workspace')
    } catch (e) {
      say(String(e))
    }
  }
  async function load(file) {
    if (!file) return
    try {
      say('Checking archive…')
      await os.call('workspace', 'restore', { file })
    } catch (e) {
      say(String(e))
    }
  }
  return (
    <div className="page">
      <article className="paper fill">
        <small>DESKTOP / PREFERENCES</small>
        <h1>Workspace settings</h1>
        <div className="line">
          <button
            onClick={() =>
              os.call('workspace', 'theme').catch((e) => say(String(e)))
            }
          >
            Switch theme
          </button>{' '}
          <span>Alt + W closes the active window</span>
        </div>
        <hr />
        <button
          onClick={async () => {
            try {
              await os.call('workspace', 'clearCache')
              say('Stored Wasm cleared. Running sessions keep their code.')
            } catch (e) {
              say(String(e))
            }
          }}
        >
          Clear stored Wasm
        </button>
        <h2>Portable workspace</h2>
        <p>
          {nodes.length} visible entries ·{' '}
          {nodes.reduce((s, n) => s + n.size, 0).toLocaleString()} bytes
        </p>
        <p>
          Export committed files, trash, installed packages, appearance,
          bookmarks and text recovery drafts. Save paintings first. Restored
          apps request fresh permissions on launch.
        </p>
        <div className="line">
          <button className="primary" onClick={save}>
            Export workspace
          </button>
          <label className="button">
            Restore workspace
            <input
              aria-label="Restore workspace"
              hidden
              type="file"
              accept=".workspace"
              onChange={(e) => {
                load(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
        </div>
      </article>
      <output>{msg}</output>
    </div>
  )
}
