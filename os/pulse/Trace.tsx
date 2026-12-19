import { useEffect, useMemo, useRef, useState } from 'react'
import { cfgSvg, highlight } from '@go-go-golems/ctk-workbench/page'
import type { IRLine } from '@go-go-golems/ctk-workbench'
import type { Row, Report } from './inspection'

export function linkedRows(report: Report, focus?: Row) {
  const related = new Set<number>()
  if (!focus) return related
  const sites = new Set([focus.site].filter(Boolean))
  const visit = (r: Row) => {
    if (related.has(r.id)) return
    related.add(r.id)
    if (r.site) sites.add(r.site)
    r.origins.forEach((i) => visit(report.rows[i]))
  }
  visit(focus)
  for (const r of report.rows)
    if ((r.site && sites.has(r.site)) || r.origins.some((i) => related.has(i)))
      related.add(r.id)
  return related
}

function download(bytes: Uint8Array) {
  const url = URL.createObjectURL(
    new Blob([bytes.slice()], { type: 'application/wasm' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = 'pulse.wasm'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
export function InstructionText({
  text,
  wasm = false,
}: {
  text: string
  wasm?: boolean
}) {
  return (
    <span
      dangerouslySetInnerHTML={{ __html: highlight(text, wasm ? 'wat' : 'ir') }}
    />
  )
}
export function Listing({ stage, ctx }) {
  const { report, focus, related, choose, bytes, fn, setFn } = ctx
  const [hex, setHex] = useState(false),
    [filter, setFilter] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const wasm = stage === 'Wasm'
  const rows = report.rows.filter((r) => r.stage === stage && r.fn === fn)
  const counts = ctx.measurement?.profile?.blocks ?? []
  const functions = Object.keys(report.blocks)
    .filter((k) => k.startsWith('Pulse/'))
    .map((k) => k.slice(6))
  useEffect(() => {
    const hit =
      list.current?.querySelector('.selected') ??
      list.current?.querySelector('.linked')
    if (hit && list.current)
      list.current.scrollTop =
        (hit as HTMLElement).offsetTop - list.current.clientHeight / 3
  }, [focus, fn, filter, hex])
  return (
    <>
      <div className="tools mini">
        <select
          aria-label={stage + ' function'}
          value={fn}
          onChange={(e) => setFn(e.target.value)}
        >
          {functions.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <input
          placeholder="Find…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <span className="muted">{rows.length} rows</span>
        {wasm && (
          <>
            <button className="btn" onClick={() => setHex(!hex)}>
              {hex ? 'Instructions' : 'Bytes'}
            </button>
            <button className="btn" onClick={() => download(bytes)}>
              ↓ .wasm
            </button>
          </>
        )}
      </div>
      {wasm && (
        <div className="readout">
          {report.signatures[functions.indexOf(fn)]} · exports{' '}
          {report.exports.join(', ')}
        </div>
      )}
      {hex ? (
        <pre>
          {Array.from(
            { length: Math.ceil(bytes.length / 16) },
            (_, i) =>
              (i * 16).toString(16).padStart(6, '0') +
              '   ' +
              [...bytes.slice(i * 16, i * 16 + 16)]
                .map((x) => x.toString(16).padStart(2, '0'))
                .join(' '),
          ).join('\n')}
        </pre>
      ) : (
        <div className="rows" ref={list}>
          {rows.map(
            (r, i) =>
              r.text.toLowerCase().includes(filter.toLowerCase()) && (
                <div key={r.id}>
                  {!wasm && rows[i - 1]?.block !== r.block && (
                    <div className="blockLabel">
                      {r.block}{' '}
                      {stage === 'Mid' &&
                        counts.length > 0 &&
                        ' · ' +
                          (counts.find(
                            (b) => b.fn === fn && b.block === r.block,
                          )?.count ?? 0) +
                          ' runs'}
                    </div>
                  )}
                  <button
                    className={
                      r === focus
                        ? 'selected'
                        : related.has(r.id)
                          ? 'linked'
                          : ''
                    }
                    onClick={() => choose(r)}
                  >
                    <small>
                      {wasm ? r.ref : (r.site?.split('/').at(-1) ?? '·')}
                    </small>
                    <InstructionText text={r.text} wasm={wasm} />
                    {!r.site && wasm && <small> ·</small>}
                  </button>
                </div>
              ),
          )}
        </div>
      )}
    </>
  )
}
function reason(r, ctx) {
  if (r.incoming?.length)
    return 'Follow an incoming argument to see the value supplied by the caller or predecessor.'
  if (r.slot >= 0 && r.stage === 'Pulse')
    return 'This parameter is supplied by the generated loop or a caller.'
  const control = ctx.report.controls.find((c) => c.slot && c.slot === r.region)
  if (control)
    return (
      'Live control ' +
      control.name +
      ' supplies ' +
      ctx.values[control.name] +
      ' at block entry, byte ' +
      control.base +
      '.'
    )
  const proof = ctx.report.accesses.find((a) => a.at === r.site)
  if (proof) {
    const region = ctx.report.regions.find((x) => x.name === proof.region)
    return (
      proof.op +
      ' ' +
      proof.region +
      '[' +
      proof.lo +
      '…' +
      proof.hi +
      '] · length ' +
      proof.length +
      '. Each element occupies four bytes. Address = ' +
      region.base +
      ' + 4 × index. The upper byte is ' +
      (region.base + 4 * proof.hi + 3) +
      '.'
    )
  }
  const source = ctx.report.rows.find(
    (x) => x.stage === 'Pulse' && x.site && x.site === r.site,
  )
  const site = ctx.sites[r.site]
  if (site?.doc) return site.doc
  switch (source?.op) {
    case 'p.repeat':
      return 'A bounded repeat becomes a loop with a counter, helper call, comparison and back edge.'
    case 'p.fmul':
      return 'Scale one floating-point signal by the other. Follow either input to see where its value comes from.'
    case 'p.const':
      return 'A literal is materialized where the computation needs it. It may be emitted more than once.'
    case 'p.and':
      return 'A bit mask bounds the possible index. For a power-of-two ring this implements wraparound.'
    case 'br':
      return 'A condition selects a successor. The selected edge supplies the destination block arguments.'
  }
  return source
    ? 'Lowered from ' + source.text + (site?.label ? ' · ' + site.label : '')
    : 'No recorded source operation. This row may be a parameter or generated compiler structure.'
}
export function Why({ ctx }) {
  const { focus: r, choose, report, sites, related } = ctx
  if (!r) return <article>Choose a line in Code, Pulse, Mid or Wasm.</article>
  const site = sites[r.site]
  const links = (title, ids) =>
    ids.length > 0 && (
      <div className="linkGroup">
        <h4>{title}</h4>
        {ids.map((id, i) => {
          const x = report.rows[id]
          return (
            <button className="jump" key={i} onClick={() => choose(x)}>
              {x.stage} · {x.text}
            </button>
          )
        })}
      </div>
    )
  return (
    <article>
      <h3>
        {r.stage} / {r.fn} / {r.ref}
      </h3>
      <button
        className="btn"
        onClick={() => ctx.setPin({ id: ctx.id, row: r })}
      >
        Pin
      </button>
      {ctx.pin && (
        <div>
          <h4>Pinned · #{ctx.pin.id}</h4>
          <button
            className="jump"
            disabled={ctx.pin.id !== ctx.id}
            onClick={() => choose(ctx.pin.row)}
          >
            {ctx.pin.row.text}
          </button>
          <button className="btn" onClick={() => ctx.setPin(null)}>
            Clear pin
          </button>
        </div>
      )}
      <p className="formula">{r.text}</p>
      <p>{reason(r, ctx)}</p>
      {r.site && (
        <button className="btn" onClick={() => ctx.open('Code')}>
          {site?.lines.length ? 'JS ' + site.lines.join(' ← ') + ' · ' : ''}
          {r.site}
        </button>
      )}
      {site?.path && <p>Instance · {site.path}</p>}
      {r.callee && (
        <button className="jump" onClick={() => ctx.setFn(r.callee)}>
          Enter {r.callee} →
        </button>
      )}
      {links(
        'Same source expression',
        ctx.matches.filter((id) => id !== r.id),
      )}
      {links('Incoming arguments', r.incoming ?? [])}
      {links('Inputs', r.inputs)}
      {links('Users', r.users)}
      {links('Origins', r.origins)}
      {links(
        'Related rows',
        [...related].filter((i) => i !== r.id && !r.origins.includes(i)),
      )}
      {r.history.map((h, i) => (
        <small key={i}>{h}</small>
      ))}
    </article>
  )
}
function CFG({ ctx, stage }) {
  const { report, fn, choose, related } = ctx
  const rows = report.rows.filter((x) => x.fn === fn && x.stage === stage)
  const lines: IRLine[] = [{ text: fn }]
  const blocks = report.blocks[stage + '/' + fn].map((b) => {
    const line = lines.length
    lines.push({ text: b.name })
    for (const r of rows.filter((x) => x.block === b.name))
      lines.push({ text: r.text, ref: r.ref || String(r.id), id: r.id })
    return { ...b, line }
  })
  lines.push({ text: '}' })
  const hit =
    rows.find((x) => x === ctx.focus) ?? rows.find((x) => related.has(x.id))
  // CTK indexes the displayed snapshot, including the function and block labels.
  const selected = hit ? lines.findIndex((line) => line.id === hit.id) : -1
  const html = cfgSvg({ fn, ir: stage, lines, blocks }, selected < 0 ? null : selected)
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    host.current?.querySelectorAll('[data-line]').forEach((el) => {
      el.setAttribute('tabindex', '0')
      el.setAttribute('role', 'button')
    })
  }, [html])
  function pick(e) {
    const line = e.target.closest('[data-line]')?.dataset.line
    const id = lines[Number(line)]?.id
    if (id !== undefined) choose(report.rows[id])
  }
  return (
    <div className="graphPane">
      <div
        ref={host}
        onClick={pick}
        onKeyDown={(e) => {
          if (e.key === 'Enter') pick(e)
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {blocks.map((b) => (
        <details key={b.name}>
          <summary>
            {b.name} ·{' '}
            {ctx.measurement?.profile?.blocks
              .find((x) => x.fn === fn && x.block === b.name)
              ?.count?.toLocaleString()}{' '}
            Full block
          </summary>
          {rows
            .filter((x) => x.block === b.name)
            .map((x) => (
              <button className="jump" key={x.id} onClick={() => choose(x)}>
                {x.text}
              </button>
            ))}
        </details>
      ))}
    </div>
  )
}
export function Graph({ ctx }) {
  const [mode, setMode] = useState('Values')
  const { report, choose, sites } = ctx
  const focus = ctx.focus ?? report.rows[0]
  const center =
    focus.stage === 'Wasm' && focus.origins.length
      ? report.rows[focus.origins[0]]
      : focus
  function column(title, rows) {
    return (
      <div>
        <h4>{title}</h4>
        {rows.map((x, i) => (
          <button
            key={i}
            className={'nodeBtn ' + (x === center ? 'active' : '')}
            onClick={() => choose(x)}
          >
            {x.ref} · {x.op}
            <small>{sites[x.site]?.label ?? x.region ?? x.fn}</small>
          </button>
        ))}
      </div>
    )
  }
  const parts = [
    ...new Set<string>(
      Object.values(sites)
        .map((x: any) => x.path)
        .filter(Boolean),
    ),
  ]
  return (
    <>
      <div className="tools mini">
        {['Values', 'Patch', 'Pulse CFG', 'Mid CFG'].map((x) => (
          <button
            key={x}
            className={'btn ' + (mode === x ? 'solid' : '')}
            onClick={() => setMode(x)}
          >
            {x}
          </button>
        ))}
        <span>{ctx.fn}</span>
      </div>
      {mode.endsWith('CFG') ? (
        <CFG ctx={ctx} stage={mode.split(' ')[0]} />
      ) : mode === 'Patch' ? (
        <div className="graphPane">
          <p>Mono input · dry bypass goes directly to master</p>
          <div className="patch">
            Source →{' '}
            <button
              className="nodeBtn"
              onClick={() =>
                choose(
                  report.rows.find((x) => x.region === 'input') ??
                    report.rows[0],
                )
              }
            >
              Input
            </button>{' '}
            →{' '}
            {parts.length
              ? parts.map((path) => (
                  <button
                    className="nodeBtn"
                    key={path}
                    onClick={() =>
                      choose(
                        report.rows.find((x) => sites[x.site]?.path === path),
                      )
                    }
                  >
                    {path}
                  </button>
                ))
              : 'Pulse'}{' '}
            →{' '}
            <button
              className="nodeBtn"
              onClick={() =>
                choose(
                  report.rows.find((x) => x.region === 'output') ??
                    report.rows[0],
                )
              }
            >
              Output
            </button>{' '}
            → Master
          </div>
          <h4>Private memory · possible accesses</h4>
          {report.regions
            .filter((r) => r.mode === 'rw')
            .map((r) => (
              <div key={r.name}>
                {r.name} · {r.type}[{r.length}]{' '}
                {report.rows
                  .filter((x) => x.region === r.name && x.stage === 'Pulse')
                  .map((x) => (
                    <button
                      key={x.id}
                      className="btn"
                      onClick={() => choose(x)}
                    >
                      {x.op} {x.ref}
                    </button>
                  ))}
              </div>
            ))}
        </div>
      ) : (
        <div className="graphPane">
          <div className="neighborhood">
            {column(
              'Inputs',
              [...center.inputs, ...(center.incoming ?? [])].map(
                (i) => report.rows[i],
              ),
            )}
            <span>→</span>
            {column('Focus', [center])}
            <span>→</span>
            {column(
              'Users',
              center.users.map((i) => report.rows[i]),
            )}
          </div>
          <p className="formula">{center.text}</p>
          <p>{reason(center, ctx)}</p>
        </div>
      )}
    </>
  )
}
