import { useState, useEffect, useRef } from 'react'

export default function Paint({ os, input }) {
  const [dirty, mark] = useState(false),
    [saving, busy] = useState(false)
  const pointer = useRef(null)
  const [s, bind] = useState(null),
    [color, pick] = useState('#285bcd'),
    [radius, size] = useState(12),
    [brush, choose] = useState(0),
    [erase, toggle] = useState(false),
    [layer, select] = useState(1)
  const [file, saved] = useState(input),
    [name, rename] = useState(input?.name ?? 'Study.png'),
    [status, say] = useState('Drag to draw · Esc cancels a stroke')
  os.useCloseGuard({ dirty, saving })
  useEffect(() => {
    let live = true

    async function init() {
      const image = file
        ? (await os.call('files', 'read', { id: file.id })).blob
        : null
      if (!live) return
      const info = await os.call('graphics', 'open', {
        image,
        extra: await os.call('registry', 'programs', { dialect: 'brush/1' }),
      })
      if (!live) return
      say('CTK / Wasm · Drag to draw · Esc cancels a stroke')
      bind(info)
    }
    init().catch((e) => say(e.message))
    return () => {
      live = false
      frame.current?.()
    }
  }, [])
  const frame = useRef(null),
    points = useRef([])
  const command = (method, input = {}) =>
    os.call('graphics', method, input).catch((e) => say(String(e)))
  function flush() {
    frame.current?.()
    frame.current = null
    if (points.current.length)
      command('points', { points: points.current.splice(0) })
  }
  function finish(cancel) {
    if (pointer.current === null) return
    pointer.current = null
    if (!cancel) {
      mark(true)
    } else {
      points.current = []
    }
    flush()
    command('finish', { cancel })
  }
  function pos(e) {
    const b = e.currentTarget.getBoundingClientRect(),
      c = e.currentTarget
    return {
      x: ((e.clientX - b.left) * c.width) / b.width,
      y: ((e.clientY - b.top) * c.height) / b.height,
      pressure: e.pointerType === 'pen' ? e.pressure : 1,
    }
  }
  async function save(download = false) {
    if (saving || pointer.current !== null) return
    busy(true)
    try {
      const blob = await os.call('graphics', 'png', {}),
        filename = name.endsWith('.png') ? name : name + '.png'
      if (download)
        return await os.call('launcher', 'download', {
          name: filename,
          data: blob,
        })
      const n = await (file?.name === filename
        ? os.call('files', 'write', {
            id: file.id,
            expectedRev: file.contentRev,
            blob,
          })
        : os.call('files', 'createFile', {
            parent: os.directory === 'root' ? 'Pictures' : os.directory,
            name: filename,
            blob,
          }))
      saved(n)
      mark(false)
      say('Saved · r' + n.contentRev + ' · ' + blob.size + ' B')
    } catch (e) {
      say(e.message)
    } finally {
      busy(false)
    }
  }
  return (
    <div className="page">
      <div className="bar">
        <input
          aria-label="Picture name"
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
        {['undo', 'redo'].map((k) => (
          <button
            key={k}
            disabled={!s || saving}
            onClick={() => {
              command(k)
              mark(true)
            }}
          >
            {k}
          </button>
        ))}
        <i />
        <button disabled={!s || saving} onClick={() => save(true)}>
          Export
        </button>
        <button
          disabled={!s || saving}
          className="primary"
          onClick={() => save()}
        >
          Save PNG
        </button>
      </div>
      <div className="drawing fill">
        <div className="tools">
          <small>BRUSH</small>
          {s?.brushes.map((n, i) => (
            <button
              key={n}
              className={!erase && brush === i ? 'primary' : ''}
              onClick={() => {
                choose(i)
                toggle(false)
              }}
            >
              {n}
            </button>
          ))}
          <button
            className={erase ? 'primary' : ''}
            onClick={() => toggle(!erase)}
          >
            Erase
          </button>
          <small>RADIUS · {radius}</small>
          <input
            aria-label="Radius"
            type="range"
            min="1"
            max="64"
            value={radius}
            onChange={(e) => size(+e.target.value)}
          />
          <small>COLOR</small>
          <input
            type="color"
            value={color}
            onChange={(e) => pick(e.target.value)}
          />
          <div className="palette">
            {[
              '#20242a',
              '#285bcd',
              '#de493c',
              '#f3b53c',
              '#368774',
              '#a584ce',
              '#dd7b99',
              '#ffffff',
            ].map((v) => (
              <button
                key={v}
                title={v}
                style={{ background: v }}
                onClick={() => pick(v)}
              />
            ))}
          </div>
          <small>LAYER</small>
          {['Base', 'Detail'].map((v, i) => (
            <button
              key={v}
              className={layer === i ? 'primary' : ''}
              onClick={() => select(i)}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="board">
          <os.Canvas
            tabIndex={0}
            aria-label="Drawing"
            onKeyDown={(e) => {
              if (e.key === 'Escape') s && finish(true)
            }}
            onPointerDown={(e) => {
              if (!s || saving || !e.isPrimary || pointer.current !== null)
                return
              pointer.current = e.pointerId
              e.currentTarget.focus()
              e.currentTarget.setPointerCapture(e.pointerId)
              command('start', {
                pos: pos(e),
                layer,
                radius,
                color,
                brush,
                erase,
              }).then((ms) => {
                if (typeof ms === 'number')
                  say('Stamp · ' + ms.toFixed(1) + ' ms')
              })
            }}
            onPointerMove={(e) => {
              if (pointer.current === e.pointerId) {
                points.current.push(pos(e))
                if (!frame.current) frame.current = os.onFrame(flush)
              }
            }}
            onPointerUp={(e) => {
              if (e.pointerId === pointer.current) finish(false)
            }}
            onLostPointerCapture={(e) => {
              if (e.pointerId === pointer.current) finish(true)
            }}
          />
        </div>
      </div>
      <output>
        {status}
        {dirty ? ' · Unsaved' : ''}
      </output>
    </div>
  )
}
