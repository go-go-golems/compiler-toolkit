import { useState, useEffect } from 'react'
import { snapshot, watch, records } from './files'
import { association } from './apps/Widgets'
const symbols = {
  Draft: 'M5 3h9l5 5v13H5z M14 3v5h5 M8 12h8 M8 16h6',
  Proof: 'M3 4h14v9 M3 4v15h7 M6 8h8 M6 12h5 M12 17l3 3 6-7',
  'Service Lab':'M9 3h6m-5 0v7l-7 10h18l-7-10V3M8 14h8',
  'Score Notes': 'M13 16V5l7-2v4l-7 2M13 16a4 3 0 1 1-8 0a4 3 0 1 1 8 0M2 5h7M2 9h7',
  'Text Lens':
    'M3 4h16M3 9h8M3 14h4m13 1a5 5 0 1 1-10 0 5 5 0 1 1 10 0m-1 4 3 3',
  Files: 'M2 6h8l2 3h10v11H2z M2 9h10',
  Markdown: 'M3 18V6l6 7 6-7v12 M20 6v12m-3-3 3 3 3-3',
  'Code Editor': 'M7 6l-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  'App Studio': 'M4 4h16v16H4z M4 9h16 M9 9v11 M13 13l3 2-3 2',
  Paint: 'M9 15L20 2l2 2-10 13z M9 15Q5 14 5 18Q5 21 2 21Q13 23 12 17',
  'Image Viewer': 'M2 3h20v18H2z M2 17l6-6 5 5 3-3 6 5 M15 7h1v1h-1z',
  Browser:
    'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M2 12h20M12 2q-9 10 0 20q9-10 0-20',
  'Synth Studio': 'M2 12h3l3-9 4 18 4-16 3 7h3',
  'Music Player': 'M9 17V6l12-3v11M9 17a3 3 0 1 1-3-3h3M21 14a3 3 0 1 1-3-3h3',
  Terminal: 'M3 5l8 7-8 7m9 0h9',
  'System Inspector': 'M2 19h20M5 15V9m7 6V3m7 12v-4',
  Settings:
    'M3 6h5m4 0h9M3 12h12m4 0h2M3 18h3m4 0h11M8 4h4v4H8zM15 10h4v4h-4zM6 16h4v4H6z',
  'IR Studio': 'M3 3h6v5H3z M15 16h6v5h-6z M6 8v5h12v3M18 13V5h-5',
}
export function Icon({ name }) {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={symbols[name] ?? 'M12 2l10 10-10 10L2 12z M9 12h6m-3-3v6'} />
    </svg>
  )
}
export function Home({ apps, launch }) {
  const [nodes, set] = useState(snapshot)
  useEffect(() => watch(() => set(snapshot())), [])
  const recent = nodes
    .filter((n) => !n.deleted && n.kind === 'file')
    .sort((a, b) => b.modifiedMs - a.modifiedMs)
    .slice(0, 5)
  const names = ['Markdown', 'Paint', 'Synth Studio', 'App Studio']
  const lens = apps.find((a) => a.title === 'Text Lens')
  return (
    <div className="home">
      <div className="home-head">
        <small>01 &nbsp; / &nbsp; LOCAL DESKTOP</small>
        <div className="signal">
          {Array.from({ length: 55 }, (_, i) => (
            <span
              key={i}
              style={{
                height:
                  8 + Math.abs(Math.sin(i * 0.24) * Math.sin(i * 0.08)) * 64,
              }}
            />
          ))}
        </div>
        <h1>
          Workspace<span>.</span>
        </h1>
        <p>Documents, graphics, audio and code</p>
      </div>
      <div className="starters">
        {names.map((name, i) => {
          const app = apps.find((a) => a.title === name)
          return (
            app && (
              <button key={name} onClick={() => launch(app)}>
                <Icon name={name} />
                <strong>
                  {
                    [
                      'Write a note',
                      'Draw an image',
                      'Make a sequence',
                      'Build an app',
                    ][i]
                  }
                </strong>
                <small>{name} ↗</small>
              </button>
            )
          )
        })}
      </div>
      <div className="recent">
        {records()
          .filter((r) => r.key.startsWith('project/'))
          .map((d) => (
            <button
              key={d.key}
              onClick={() =>
                launch(
                  apps.find((a) => a.title === 'App Studio'),
                  { draft: d },
                )
              }
            >
              <strong>Recover project</strong>
              <i />
              <small>
                {Object.keys(d.project.files).join(' · ') || 'App builder'}
              </small>
            </button>
          ))}
        {records()
          .filter((r) => r.key.startsWith('draft/'))
          .map((d) => (
            <button
              key={d.key}
              onClick={() =>
                launch(
                  apps.find(
                    (a) =>
                      a.title ===
                      (d.mode === 'md' ? 'Markdown' : 'Code Editor'),
                  ),
                  { draft: d },
                )
              }
            >
              <strong>Recover {d.name}</strong>
              <i />
              <small>{d.text.length} characters</small>
            </button>
          ))}
        <div className="line">
          <small>RECENT FILES</small>
          <i />
          {lens && (
            <button className="plain" onClick={() => launch(lens)}>
              <Icon name="Text Lens" /> Text Lens
            </button>
          )}
          <button
            className="plain"
            onClick={() => launch(apps.find((a) => a.title === 'Files'))}
          >
            Browse files →
          </button>
        </div>
        {recent.map((n) => (
          <button
            key={n.id}
            onClick={() =>
              launch(
                apps.find((a) => a.title === association(n)),
                { id: n.id },
              )
            }
          >
            <Icon name={association(n)} />
            <strong>{n.name}</strong>
            <i />
            <small>
              {nodes.find((f) => f.id === n.parent)?.name} &nbsp; / &nbsp;{' '}
              {n.blob.size} B
            </small>
          </button>
        ))}
      </div>
    </div>
  )
}
