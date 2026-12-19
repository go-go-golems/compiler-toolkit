import { useState } from 'react'

function number(x, precision = 1) {
  return x === undefined ? '—' : x.toFixed(precision)
}
function bytes(n) {
  return n === undefined
    ? '—'
    : n < 1024
      ? n + ' B'
      : (n / 1024).toFixed(1) + ' KiB'
}
function Metrics({ pairs }) {
  return (
    <dl>
      {pairs.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
function Session({ session: s }) {
  const p = s.preparation
  return (
    <div className="perf-session">
      <div className="perf-heading">
        <strong>{s.program}</strong>
        <span>
          {p.source}
          {p.shared ? ' · reused' : ''}
        </span>
        <small title={p.key}>
          #{s.id} · {p.key.slice(0, 12)}
        </small>
      </div>
      <Metrics
        pairs={[
          ['Prepare wait', number(p.waitMs, 2) + ' ms'],
          ['Lookup', number(p.lookupMs, 2)],
          ['Emit', number(p.emitMs, 2)],
          ['Native', number(p.nativeMs, 2)],
          ['Module setup', number(p.setupMs, 2)],
          ['Link', number(p.linkMs, 2)],
        ]}
      />
      <Metrics
        pairs={[
          ['Calls', s.calls],
          ['Integer', s.integer],
          ['Bailouts', s.bailouts],
          ['Operations', s.operations],
          ['Imports', s.crossings],
          ['Linear', bytes(s.linearBytes)],
        ]}
      />
    </div>
  )
}
export default function Performance({ snapshot, trace, explore, paused }) {
  const [id, pick] = useState()
  const perf = snapshot.performance
  const rows = perf.owners
  const inspector = (r) => r.app === 'local.inspector'
  const order = rows.filter((r) => !inspector(r)).concat(rows.filter(inspector))
  const current =
    order.find((r) => r.owner === id) ??
    order.find((r) => r.realm === 'Window') ??
    order[0]
  if (!current) return <p>Waiting for processes…</p>
  const t = current.traffic,
    a = current.audio,
    boot = perf.boot
  const request = snapshot.events.find((e) => e.request === t.lastRequest)
  const max = Math.max(...rows.map((r) => r.rates?.active ?? 0))
  return (
    <div className="perf">
      <div className="perf-heading">
        <strong>Performance</strong>
        <span>
          {paused
            ? 'Paused'
            : perf.intervalMs
              ? 'Live · ' + number(perf.intervalMs, 0) + ' ms'
              : 'Sampling…'}
        </span>
        <i />
        <small>
          {perf.images} live images · {bytes(perf.imageBytes)} unique Wasm ·{' '}
          {bytes(perf.linearBytes)} linear
        </small>
      </div>
      <div className="perf-list">
        <div className="perf-row perf-head">
          <span>Process</span>
          <span>Active ms/s</span>
          <span>Calls/s</span>
          <span>Requests/s</span>
          <span>Imports/s</span>
          <span>Blocks/s</span>
          <span>Origin</span>
        </div>
        {order.map((r) => {
          const rate = r.rates ?? {}
          const p = r.sessions[0]?.preparation
          return (
            <button
              className="perf-row"
              key={r.owner}
              aria-pressed={current.owner === r.owner}
              onClick={() => pick(r.owner)}
            >
              <span>
                <small>#{r.owner}</small> {r.title}
              </span>
              <span className="perf-active">
                <b
                  style={{
                    width: (max ? ((rate.active ?? 0) / max) * 100 : 0) + '%',
                  }}
                />
                {number(rate.active, 2)}
              </span>
              <span>{number(rate.calls)}</span>
              <span>{number(rate.requests)}</span>
              <span>{number(rate.imports, 0)}</span>
              <span>{number(rate.blocks, 0)}</span>
              <span>
                {r.sessions.length > 1
                  ? 'Multiple'
                  : p?.shared
                    ? 'Reused'
                    : (p?.source ?? '—')}
              </span>
            </button>
          )
        })}
      </div>
      <div className="perf-detail">
        <div className="perf-heading">
          <strong>{current.title}</strong>
          <small>
            #{current.owner} · {current.realm}
          </small>
          <i />
          {request && (
            <button onClick={() => trace(request.request)}>
              Request #{request.request} ↗
            </button>
          )}
          {!!current.sessions.length && (
            <button onClick={() => explore({ owner: current.owner })}>
              Open program ↗
            </button>
          )}
        </div>
        {!!current.sessions.length && (
          <small>Preparation in ms · Session totals</small>
        )}
        {current.sessions.map((s) => (
          <Session key={s.id} session={s} />
        ))}
        {current.realm === 'System' ? (
          <Metrics
            pairs={[
              ['Catalog ms', number(boot.catalogMs)],
              ['Verified', boot.verified],
              ['Verify ms', number(boot.verificationMs)],
            ]}
          />
        ) : (
          !current.sessions.length && (
            <p>Execution timing unavailable in this realm.</p>
          )
        )}
        <div className="perf-sub">
          Service traffic · Lifetime counts and interval means
        </div>
        <Metrics
          pairs={[
            ['Requests', t.attempts],
            ['Dispatched', t.dispatches],
            ['Replies', t.replies],
            ['Denied', t.denied],
            ['Queue ms', number(current.rates?.queueMs, 2)],
            ['Root ms', number(current.rates?.rootMs, 2)],
          ]}
        />
        {a && (
          <div>
            <div className="perf-sub">
              Audio · {a.live ? 'Playing' : 'Stopped'} · {bytes(a.bytes)}
            </div>
            <Metrics
              pairs={[
                ['Revision', a.revision ?? '—'],
                ['Blocks', a.stats?.blocks ?? '—'],
                ['Clips', a.stats?.clips ?? '—'],
                ['Invalid', a.stats?.invalid ?? '—'],
                ['Traps', a.stats?.traps ?? '—'],
                [
                  'Age (ms)',
                  a.receivedMs === undefined
                    ? '—'
                    : number(perf.atMs - a.receivedMs, 0),
                ],
              ]}
            />
          </div>
        )}
      </div>

      <small>
        Active measures synchronous guest and host time. Bars scale to the
        busiest process. A dash means no observation.
      </small>
    </div>
  )
}
