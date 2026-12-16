export function View({ view, state, emit, status, surface }: any) {
  return (
    <div className="widgets">
      {view.map(([kind, label, name], i) => {
        if (kind === 'label')
          return (
            <output key={i}>
              {label} · {state[name]}
            </output>
          )
        if (kind === 'status') return <output key={i}>{status}</output>
        if (kind === 'surface') return <div key={i}>{surface}</div>
        if (kind === 'slider')
          return (
            <label key={i}>
              {label}{' '}
              <input
                aria-label={label}
                type="range"
                min=".01"
                max="1"
                step=".01"
                value={state.tone}
                onChange={(e) => emit(name, +e.target.value)}
              />{' '}
              {state.tone}
            </label>
          )
        return (
          <button key={i} onClick={() => emit(name, 0)}>
            {label}
          </button>
        )
      })}
    </div>
  )
}
