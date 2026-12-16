import { useState } from 'react'
import { useFiles } from 'patchos/ui'
export default function Music({ os, input }) {
  const tracks = useFiles(os).filter((n) => n.mime.startsWith('audio/'))
  const [id, set] = useState(input?.id),
    [tone, adjust] = useState(0.45),
    [status, say] = useState('Choose a workspace track or load audio from disk')
  const track = tracks.find((n) => n.id === id) ?? tracks[0]
  async function play(file) {
    try {
      say('Decoding…')
      const data =
        file ?? (await os.call('files', 'read', { id: track.id })).blob
      const r = await os.call('player', 'play', { file: data, tone, bpm: 120 })
      say(r.status + ' · ' + (file?.name ?? track.name))
    } catch (e) {
      say(e.message)
    }
  }
  return (
    <div className="page">
      <div className="bar">
        <select
          aria-label="Workspace track"
          disabled={!track}
          value={track?.id ?? ''}
          onChange={(e) => set(e.target.value)}
        >
          {!track && <option value="">No workspace tracks</option>}
          {tracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button disabled={!track} onClick={() => play()}>
          Play loop
        </button>
        <button
          onClick={() =>
            os
              .call('player', 'stop', {})
              .then((r) => say(r.status))
              .catch((e) => say(e.message))
          }
        >
          Stop
        </button>
      </div>
      <os.Scope service="player" />
      <div className="bar">
        Tone
        <input
          type="range"
          aria-label="Tone"
          min=".01"
          max="1"
          step=".01"
          value={tone}
          onChange={(e) => {
            adjust(+e.target.value)
            os.call('player', 'setParam', { value: +e.target.value }).catch(
              (e) => say(e.message),
            )
          }}
        />
        <input
          type="file"
          aria-label="Load audio"
          accept="audio/*"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) play(file)
          }}
        />
      </div>
      <output>{status}</output>
    </div>
  )
}
