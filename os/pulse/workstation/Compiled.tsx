import React, { useState } from 'react'
import { highlight } from '@go-go-golems/ctk-workbench/page'
import type { CompilerTrace, ListingRow } from '../ctk-js-wasm/abi'
import type { CallStats } from '../ctk-js-wasm/session'

export type Artifact = CompilerTrace & {
  matched: boolean
  compileMs?: number
  stats?: CallStats
}
type Body = Artifact['variants'][number]
type Props = {
  artifact: Artifact
  body: Body
  offset?: number
  line: number
  select: (row: ListingRow) => void
}

function Rows({
  rows,
  line,
  offset,
  select,
}: { rows: ListingRow[] } & Pick<Props, 'line' | 'offset' | 'select'>) {
  return (
    <>
      {rows.map((r, i) => {
        if (r.ignLines)
          return (
            <div
              key={i}
              className={
                'cx-row cx-emitted' +
                (r.ignLines.includes(line) ? ' cx-selected' : '')
              }
            >
              <small>{i}</small>
              <span
                dangerouslySetInnerHTML={{ __html: highlight(r.text, 'ir') }}
              />
              <i />
              {r.ignLines.map((ignLine) => (
                <button
                  key={ignLine}
                  className="cx-origin"
                  onClick={() => select({ ...r, ignLine })}
                >
                  ign {ignLine + 1}
                </button>
              ))}
            </div>
          )
        const linked = r.offset !== undefined || r.ignLine !== undefined
        const active =
          r.ignLine !== undefined
            ? r.ignLine === line
            : linked && offset === r.offset
        return (
          <button
            key={i}
            disabled={!linked}
            className={'cx-row cx-emitted' + (active ? ' cx-selected' : '')}
            onClick={() => select(r)}
            title={
              r.ignLine !== undefined
                ? 'Go to ign row ' + (r.ignLine + 1)
                : linked
                  ? 'Go to bytecode @' + r.offset
                  : 'No source position'
            }
          >
            <small>{i}</small>
            <span
              dangerouslySetInnerHTML={{ __html: highlight(r.text, 'ir') }}
            />
            <i />
            {!!r.refs?.length && <small>{r.refs.join(' ')}</small>}
            {r.offset !== undefined && (
              <small className="cx-origin">@{r.offset}</small>
            )}
          </button>
        )
      })}
    </>
  )
}

export function CompilerPasses({
  body,
  artifact,
  line,
  offset,
  select,
}: Props) {
  const steps = body.stages
  const [index, pick] = useState(() =>
    steps.reduce((last, s, i) => (s.rows ? i : last), 0),
  )
  const [timing, toggle] = useState(false)
  const step = steps[index]
  const rows = steps
    .slice(0, index + 1)
    .reverse()
    .find((s) => s.rows)?.rows
  return (
    <>
      <div className="cx-strip cx-compiler">
        <select
          aria-label="Compiler pass"
          value={index}
          onChange={(e) => {
            pick(Number(e.target.value))
            toggle(false)
          }}
        >
          {steps.map((s, i) => (
            <option key={i} value={i}>
              {i + 1} · {s.dialect} / {s.name}
              {s.rows ? '' : ' · unchanged'}
            </option>
          ))}
        </select>
        <button
          title="Previous pass"
          disabled={!index}
          onClick={() => {
            pick(index - 1)
            toggle(false)
          }}
        >
          ←
        </button>
        <button
          title="Next pass"
          disabled={index + 1 >= steps.length}
          onClick={() => {
            pick(index + 1)
            toggle(false)
          }}
        >
          →
        </button>
        <button aria-pressed={timing} onClick={() => toggle(!timing)}>
          Timings
        </button>
      </div>
      {timing ? (
        <>
          <small className="cx-note">
            Instrumented replay · whole module · self time
          </small>
          {artifact.timings.map((s, i) => (
            <div key={i} className="cx-row">
              <b>{s.name}</b>
              <i />
              {s.runs}× <strong>{s.ms.toFixed(2)} ms</strong>
            </div>
          ))}
        </>
      ) : (
        <>
          <small className="cx-note">
            {body.name} · step {index + 1} of {steps.length} ·{' '}
            {step?.name === 'input'
              ? 'input'
              : step?.rows
                ? 'changed'
                : 'unchanged'}
          </small>
          {rows && (
            <Rows rows={rows} line={line} offset={offset} select={select} />
          )}
        </>
      )}
    </>
  )
}

function download(artifact: Artifact) {
  const a = document.createElement('a')
  a.download = 'patchos.wasm'
  const url = URL.createObjectURL(
    new Blob([artifact.bytes.slice()], { type: 'application/wasm' }),
  )
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
export function WasmBody({
  artifact,
  body,
  line,
  offset,
  select,
  choose,
}: { choose: (integer: boolean) => void } & Props) {
  const { stats, variants, reason } = artifact
  return (
    <>
      <div className="cx-strip cx-compiler">
        {variants.map((v, i) => (
          <button
            key={v.name}
            aria-pressed={v === body}
            onClick={() => choose(i === 1)}
          >
            {i ? 'Checked i32' : 'General'}
          </button>
        ))}
        <small>
          {body.instructions.length} instructions · {body.locals} locals
        </small>
        <i />
        <button
          title="Download full Wasm module"
          onClick={() => download(artifact)}
        >
          ↓ {artifact.bytes.length.toLocaleString('en-US')} B
        </button>
      </div>
      <div className="cx-note cx-module">
        <b>
          {artifact.matched
            ? 'Verified against prepared bytes'
            : 'Draft compilation'}
        </b>
        {' · '}
        {artifact.functions} functions · {artifact.imports} imports
        {artifact.compileMs !== undefined && (
          <> · prepared in {artifact.compileMs.toFixed(1)} ms</>
        )}
        {stats && (
          <div>
            Session · {stats.calls} {stats.calls === 1 ? 'entry' : 'entries'} ·{' '}
            {stats.integer} i32 · {stats.bailouts} bailouts · {stats.operations}{' '}
            metered ops
          </div>
        )}
        {reason && <div>General only · {reason}</div>}
      </div>
      <Rows
        rows={body.instructions}
        line={line}
        offset={offset}
        select={select}
      />
    </>
  )
}
