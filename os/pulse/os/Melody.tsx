const pitches = Array.from({ length: 73 }, (_, i) => i + 24)
const name = (n: number) =>
  ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][n % 12] +
  (Math.floor(n / 12) - 1)
export function Melody({ plan, score, live, tick, patch }) {
  return (
    <>
      <div className="line">
        Step · add / mute <span>Pitch · select a note, rest or auto</span>
      </div>
      <div className="steps">
        {plan.events.map((e, i) => {
          const muted = score.mute.includes(i)
          const unmute = score.mute.filter((x) => x !== i)
          const pitch = e
            ? Math.round(69 + 12 * Math.log2(e.hz / 440))
            : score.notes?.[i]
          const now =
            live &&
            Math.floor((tick * live.plan.bpm) / 30) %
              live.plan.events.length ===
              i
          const set = (value: string) => {
            const notes = { ...score.notes }
            if (value === 'auto') delete notes[i]
            else notes[i] = value === 'rest' ? null : Number(value)
            patch({ notes, mute: unmute })
          }
          return (
            <div key={i} className={now ? 'now' : ''}>
              <button
                title={
                  (muted ? 'Unmute' : e ? 'Mute' : 'Add C2 at') +
                  ' step ' +
                  (i + 1)
                }
                className={e ? 'hit' : ''}
                onClick={() =>
                  !e && !muted
                    ? set('36')
                    : patch({ mute: muted ? unmute : [...unmute, i] })
                }
              >
                {muted ? '×' : i + 1}
              </button>
              <select
                aria-label={'Pitch step ' + (i + 1)}
                value={pitch ?? 'rest'}
                className={Object.hasOwn(score.notes ?? {}, i) ? 'manual' : ''}
                onChange={(ev) => set(ev.target.value)}
              >
                <option value="auto">Auto</option>
                <option value="rest">–</option>
                {pitches.map((n) => (
                  <option key={n} value={n}>
                    {name(n)}
                  </option>
                ))}
              </select>
            </div>
          )
        })}
      </div>
    </>
  )
}
