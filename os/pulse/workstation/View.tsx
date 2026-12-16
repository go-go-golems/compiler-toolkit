import { Scope } from './Scope'
import { useState, useRef } from 'react'
// Hold an edit locally until the most recent change is acknowledged. Earlier
// service replies must not replace characters that have not been sent yet.
function Field({ as: Tag = 'input', value, onChange, ...props }: any) {
  const [draft, edit] = useState<string>()
  const last = useRef(0)
  return (
    <Tag
      {...props}
      value={draft ?? value}
      onChange={(e) => {
        const seq = ++last.current
        if (props.type !== 'checkbox') edit(e.target.value)
        Promise.resolve(onChange(e)).finally(() => {
          if (seq === last.current) edit(undefined)
        })
      }}
    />
  )
}
export function View({ snapshot, send, owner }) {
  const [error, report] = useState('')
  function render(n): any {
    if (!n) return null
    const {
      kind,
      key,
      options: p,
      value: val,
      events,
      active,
      children,
      path,
    } = n
    function emit(name, event: any = null) {
      if (!Object.hasOwn(events, name) && kind !== 'tabs') return
      report('')
      return send({ path, name, event }).catch((e) => report(String(e)))
    }
    const attr = {
      disabled: p.disabled,
      title: p.tooltip,
      'aria-label': p.ariaLabel ?? p.label,
    }
    const label = String(p.label ?? '')
    const nested = () => children.map(render)
    switch (kind) {
      case 'list': {
        return (
          <div
            key={key}
            className={p.columns ? 'matrix' : ''}
            style={
              p.columns
                ? {
                    gridTemplateColumns:
                      'repeat(' + Math.min(64, p.columns) + ',minmax(0,1fr))',
                  }
                : undefined
            }
          >
            {children.map((row) => (
              <div key={row.key}>{render(row.child)}</div>
            ))}
          </div>
        )
      }
      case 'button':
        return (
          <button
            key={key}
            className={active ? 'primary' : ''}
            {...attr}
            onClick={() => emit('click')}
          >
            {String(val)}
          </button>
        )
      case 'text':
      case 'icon':
        return <span key={key}>{String(val)}</span>
      case 'input':
      case 'slider':
      case 'checkbox':
        return (
          <label key={key}>
            {label}
            <Field
              {...attr}
              type={
                kind === 'input'
                  ? p.type === 'number'
                    ? 'number'
                    : 'text'
                  : kind === 'slider'
                    ? 'range'
                    : 'checkbox'
              }
              min={p.min}
              max={p.max}
              step={p.step}
              maxLength={p.max}
              checked={kind === 'checkbox' ? !!val : undefined}
              value={kind === 'checkbox' ? undefined : val}
              onChange={(e) =>
                emit('change', {
                  value:
                    kind === 'checkbox'
                      ? e.target.checked
                      : kind === 'slider' || p.type === 'number'
                        ? e.target.valueAsNumber
                        : e.target.value,
                })
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') emit('submit')
              }}
            />
            {kind === 'slider' && String(val)}
          </label>
        )
      case 'textarea':
      case 'editor':
        return (
          <Field
            as="textarea"
            key={key}
            {...attr}
            value={val}
            readOnly={p.readOnly}
            onChange={(e) => emit('change', { value: e.target.value })}
          />
        )
      case 'select':
      case 'menu':
        return (
          <label key={key}>
            {label}
            <select
              {...attr}
              value={val ?? ''}
              onChange={(e) =>
                emit(kind === 'menu' ? 'select' : 'change', {
                  value: e.target.value,
                })
              }
            >
              {(p.options ?? p.items).map((o) => (
                <option key={o.value ?? o.id ?? o} value={o.value ?? o.id ?? o}>
                  {o.label ?? o}
                </option>
              ))}
            </select>
          </label>
        )
      case 'table':
      case 'tree':
        return (
          <table key={key}>
            <thead>
              <tr>
                {p.columns?.map((c) => (
                  <th key={c.field}>
                    <button onClick={() => emit('sort', { field: c.field })}>
                      {c.title}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {val.map((r) => (
                <tr key={r[p.keyBy ?? 'id']}>
                  <td>
                    <button
                      onClick={() =>
                        emit('select', { key: r[p.keyBy ?? 'id'] })
                      }
                    >
                      {r.name ?? r.label ?? r[p.keyBy]}
                    </button>
                  </td>
                  {p.columns?.map((c) => (
                    <td key={c.field}>{String(r[c.field])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )
      case 'surface':
        return <Scope key={key} owner={owner} program={val ?? undefined} />
      case 'richText':
        return <p key={key}>{String(val)}</p>
      case 'progress':
        return <progress key={key} value={val} max={p.max} />
      case 'tabs':
        return (
          <div key={key}>
            <div>
              {p.keys.map((k) => (
                <button key={k} onClick={() => emit('change', { key: k })}>
                  {k}
                </button>
              ))}
            </div>
            {nested()}
          </div>
        )
      default:
        return (
          <div
            key={key}
            className={'layout ' + kind}
            style={{
              gridTemplateColumns:
                kind === 'grid'
                  ? 'repeat(' +
                    Math.min(64, Number(p.columns) || 1) +
                    ',minmax(0,1fr))'
                  : undefined,
            }}
          >
            {nested()}
          </div>
        )
    }
  }
  try {
    return (
      <div className="package">
        {render(snapshot.tree)}
        {snapshot.error && <output>{snapshot.error}</output>}
        {error && <output>{error}</output>}
      </div>
    )
  } catch (e) {
    return <output>{String(e)}</output>
  }
}
