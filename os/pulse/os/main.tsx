import { ApplicationsBrowser } from './ApplicationsBrowser'
import {
  parseProject,
  connections,
  programNames,
  save,
  projectBytes,
} from './project'
import { createRoot } from 'react-dom/client'
import { useReducer, useEffect, useState } from 'react'
import { Provider } from 'react-redux'
import { Rack } from './rack'
import { Studio, showSource, store, dock, resetDrafts } from './studio'
function Desktop() {
  const [, refresh] = useReducer((x) => x + 1, 0)
  const [rack, setRack] = useState(() => new Rack(refresh))
  const [browsing, browse] = useState(false)
  const [title, name] = useState('Bass sequence')
  const [proposed, preview] = useState<any>()
  async function read(file: File) {
    try {
      if (file.size > projectBytes) throw Error('Project exceeds 2 MiB')
      const candidate = parseProject(await file.text())
      for (const name of programNames)
        await rack.verify(name, candidate.programs[name])
      if (!rack.closed) preview(candidate)
    } catch (e) {
      rack.error = String(e)
      preview(null)
      refresh()
    }
  }
  function replace(
    project?,
    label = project ? 'Imported project' : 'Bass sequence',
  ) {
    name(label)
    preview(null)
    resetDrafts()
    setRack(new Rack(refresh, project))
  }
  useEffect(() => {
    rack.init().catch((e) => {
      rack.error = String(e)
      refresh()
    })
    const exit = () => rack.close()
    window.addEventListener('pagehide', exit)
    return () => {
      window.removeEventListener('pagehide', exit)
      rack.close()
    }
  }, [rack])
  return (
    <>
      <div className="tools top">
        <b className="logo">
          Patch<span>OS</span>
        </b>
        <button
          className="btn solid"
          onClick={() => browse(true)}
          disabled={!rack.ui}
        >
          Applications
        </button>
        <strong>{title}</strong>
        <span className="sp" />
        <button className="btn" disabled={!rack.ui} onClick={() => save(rack)}>
          Export
        </button>
        <label className="btn">
          Open project
          <input
            aria-label="Open project"
            type="file"
            accept=".json"
            hidden
            disabled={!rack.ui}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) read(file)
              e.target.value = ''
            }}
          />
        </label>
        <button
          className="btn"
          onClick={() => {
            rack.close()
            rack.ui = null
            rack.status = 'Destroyed'
            rack.error = ''
            refresh()
          }}
        >
          Destroy
        </button>
        <button className="btn" onClick={() => dock.applyLayout('studio')}>
          Studio
        </button>
        <button className="btn" onClick={() => dock.applyLayout('trace')}>
          Trace
        </button>
        <button
          className="btn"
          onClick={() => {
            replace()
          }}
        >
          Reset
        </button>
        <button
          className="btn"
          onClick={() => {
            document.documentElement.dataset.theme =
              document.documentElement.dataset.theme === 'dark'
                ? 'light'
                : 'dark'
          }}
        >
          ◐ Theme
        </button>
      </div>
      <div className="readout" role="status">
        {rack.error || rack.status} · {rack.workers.size} workers ·{' '}
        {rack.k.events.length} events
      </div>
      {proposed && (
        <div className="tools">
          Replace project and grant {connections.join(' · ')}?{' '}
          <button className="btn" onClick={() => replace(proposed)}>
            Install silently
          </button>
          <button className="btn" onClick={() => preview(null)}>
            Cancel
          </button>
        </div>
      )}
      {browsing && (
        <ApplicationsBrowser
          rack={rack}
          close={() => browse(false)}
          edit={(kind) => {
            browse(false)
            showSource(kind)
          }}
          start={(app, kind) => {
            browse(false)
            replace(app.project, app.title)
            dock.applyLayout('studio')
            showSource(kind)
          }}
        />
      )}
      {rack.ui && <Studio title={title} rack={rack} refresh={refresh} />}
    </>
  )
}
createRoot(document.querySelector('header')!).render(
  <Provider store={store}>
    <Desktop />
  </Provider>,
)
