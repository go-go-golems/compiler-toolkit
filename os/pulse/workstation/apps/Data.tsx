import { jsxLanguage } from '@codemirror/lang-javascript'
import { parseMixed } from '@lezer/common'
import { InstructionText } from '../../Trace'
import { presentations, type Line, type Section } from './listings'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { stringify } from 'yaml'
import { yamlLanguage } from '@codemirror/lang-yaml'
import { styleTags, tags } from '@lezer/highlight'
import { Editor } from '../../Editor'
// In a package the outer script is JS, while the .react argument is JSX.
// The same language also handles standalone JSX from a live window.
export const packageLanguage = jsxLanguage.configure({
  wrap: parseMixed((node, input) => {
    if (node.name !== 'TemplateString' || node.to - node.from <= 2) return null
    const prop = node.node.parent?.prevSibling?.lastChild
    if (
      prop?.name !== 'PropertyName' ||
      input.read(prop.from, prop.to) !== 'react'
    )
      return null
    return {
      parser: jsxLanguage.parser,
      overlay: [{ from: node.from + 1, to: node.to - 1 }],
    }
  }),
})
export const yamlMode = yamlLanguage.configure({
  props: [
    styleTags({
      Literal: tags.number,
      'Key/Literal': tags.propertyName,
      QuotedLiteral: tags.string,
    }),
  ],
})
export const dump = (value) =>
  stringify(value ?? null, {
    lineWidth: 0,
    defaultStringType: 'QUOTE_DOUBLE',
    defaultKeyType: 'PLAIN',
    aliasDuplicateObjects: false,
  }).trimEnd()
const Source = memo(function Source({
  value,
  js = false,
  sourceLine,
}: {
  value: any
  js?: boolean
  sourceLine?: number
}) {
  const text = useMemo(() => (js ? value : dump(value)), [js, value])
  const sites = useMemo(
    () => (sourceLine ? { origin: { lines: [sourceLine], cols: [1] } } : {}),
    [sourceLine],
  )
  return (
    <div className="editor code-view">
      <Editor
        js={js}
        language={js ? packageLanguage : yamlMode}
        label={js ? 'Inspected code' : 'YAML'}
        preset={js ? 'inspect' : 'yaml'}
        text={text}
        readOnly
        edit={() => {}}
        docs={[]}
        sites={sites}
        site="origin"
        pick={() => {}}
      />
    </div>
  )
})
export function PackageData({ bundle }) {
  const { source, ...wire } = bundle
  return <Code value={wire} />
}

export type CodeLocation = { fn: string; offset?: number; line?: number }
export function originsOf(ign) {
  const origins = new Set<string>()
  for (const fn of ign.functions)
    for (const block of fn.blocks)
      for (const op of block.lines) if (op.origin) origins.add(op.origin.where)
  return origins
}
type LiveListing = {
  target?: CodeLocation
  open: (tab: string, location?: CodeLocation) => void
  calls: Map<string, number>
  origins: Set<string>
  declaration?: { file: string; line: number; text: string }
}

function Heading({ section, calls }: { section: Section; calls?: number }) {
  const { name, dialect, path, lines } = section
  const count =
    dialect === 'ign'
      ? lines.filter((l) => l.inputs).length
      : section.fn
        ? lines.filter((l) => l.offset !== undefined).length
        : lines.length
  const unit =
    dialect === 'CTK' || dialect === 'ign'
      ? 'op'
      : section.fn
        ? 'instruction'
        : 'line'
  return (
    <span className="ir-heading">
      <strong>{name}</strong>
      <span className="ir-meta">
        <span className="ir-dialect">{dialect}</span>
        {path !== '$' && <small className="ir-path" title={path}>{path}</small>}
        {calls !== undefined && (
          <b className="ir-calls">
            {calls} {calls === 1 ? 'call' : 'calls'}
          </b>
        )}
        <small>
          {count} {unit}
          {count !== 1 && 's'}
        </small>
      </span>
    </span>
  )
}

function Listing({
  section,
  grouped,
  offset,
  live,
  jump,
  functions,
}: {
  section: Section
  grouped: boolean
  offset?: number
  live?: LiveListing
  jump: (to: Section, offset?: number) => void
  functions: Map<string, Section>
}) {
  const [active, pick] = useState<number>()
  const [preview, expand] = useState<number>()
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (offset !== undefined)
      container.current
        ?.querySelector('[data-traced]')
        ?.scrollIntoView({ block: 'nearest' })
  }, [offset])
  const { fn, dialect, lines } = section
  const focus = active === undefined ? undefined : lines[active]
  const bytecode = dialect === 'ctk-js/1'
  const ign = dialect === 'ign'
  const pool = bytecode ? lines.findIndex((l) => l.constant) : -1

  function renderLine(line: Line, index: number) {
    const selected = focus === line
    const linked =
      !!focus &&
      ((line.id !== undefined && focus.inputs?.includes(line.id)) ||
        (focus.id !== undefined && line.inputs?.includes(focus.id)))
    const style = selected ? 'selected' : linked ? 'linked' : ''
    const toggle = () => pick(selected ? undefined : index)
    if (dialect === 'CTK')
      return (
        <button
          key={index}
          aria-pressed={selected}
          className={'ir-expression ' + style}
          onClick={toggle}
        >
          <span className="result-id">%{line.id}</span>
          <span className="result-type">{line.type}</span>
          <span>=</span>
          <InstructionText text={line.text} />
        </button>
      )

    const { origin, offset: pc } = line
    const traced = pc !== undefined && pc === offset
    const target = line.closure && functions.get(line.closure)
    const location = fn ? { fn, offset: pc } : undefined
    const other = bytecode ? 'ign IR' : 'Bytecode'
    const mapped =
      live &&
      location &&
      pc !== undefined &&
      (ign || live.origins.has(fn + '@' + pc))
    const instruction = (
      <InstructionText wasm={dialect === 'Wasm'} text={line.text} />
    )
    return (
      <div
        key={index}
        className={'ir-line ' + style}
        data-traced={traced || undefined}
      >
        <small>
          {mapped ? (
            <button
              className="ir-link pc"
              title={'Open ' + other + ' at offset ' + pc}
              onClick={() => live.open(other, location)}
            >
              @{pc}
            </button>
          ) : pc !== undefined ? (
            '@' + pc
          ) : fn ? (
            ''
          ) : (
            index + 1
          )}
        </small>
        <div className="ir-body">
          {ign && line.inputs ? (
            <button
              className="ir-op"
              title="Trace inputs and uses"
              aria-pressed={selected}
              onClick={toggle}
            >
              {instruction}
            </button>
          ) : (
            instruction
          )}
          {line.binding && (
            <b
              className="ir-binding"
              title="Lexical binding checked by this load"
            >
              {line.binding}
            </b>
          )}
          {target && (
            <button
              className="ir-link closure"
              title={'Open function ' + target.fn}
              onClick={() => jump(target)}
            >
              → @{target.fn}
            </button>
          )}
          {origin && preview === index && (
            <div className="ir-preview">
              {origin.where} · {origin.text}
            </div>
          )}
        </div>
        {origin &&
          !(ign && mapped) &&
          (live && location && origin.line ? (
            <button
              className="ir-link source-line"
              title={'Open ' + origin.where + ' · ' + origin.text}
              onClick={() =>
                live.open('JSX', { ...location, line: origin.line })
              }
            >
              L{origin.line}
            </button>
          ) : (
            <button
              className="ir-link source-line"
              title={origin.where + ' · ' + origin.text}
              aria-expanded={preview === index}
              onClick={() => expand(preview === index ? undefined : index)}
            >
              {origin.line ? 'L' + origin.line : 'Origin'}
            </button>
          ))}
      </div>
    )
  }
  return (
    <div className="program-section" ref={container}>
      {grouped && (
        <div className="blockLabel">
          <Heading
            section={section}
            calls={fn ? live?.calls.get(fn) : undefined}
          />
        </div>
      )}
      {!lines.length && (
        <small className="empty-program">No instructions</small>
      )}
      {(pool < 0 ? lines : lines.slice(0, pool)).map(renderLine)}
      {pool >= 0 && (
        <details className="ir-pool">
          <summary>Constant pool · {lines.length - pool}</summary>
          {lines.slice(pool).map((line, i) => renderLine(line, pool + i))}
        </details>
      )}
    </div>
  )
}

function Presented({
  sections,
  value,
  live,
}: {
  sections: Section[]
  value: any
  live?: LiveListing
}) {
  const [format, setFormat] = useState('Listing')
  const ctk = sections[0].dialect === 'CTK'
  // A captured request may hold multiple executables with identical functions.
  // Resolve all references within their own envelope path and dialect.
  const scope = (s: Section) => JSON.stringify([s.path, s.dialect])
  const id = (s: Section) => scope(s) + s.name
  const groups = useMemo(() => {
    const result = new Map<string, Map<string, Section>>()
    for (const s of sections) {
      const key = scope(s)
      if (!result.has(key)) result.set(key, new Map())
      if (s.fn) result.get(key)!.set(s.fn, s)
    }
    return result
  }, [sections])
  const [cursor, setCursor] = useState<{ id: string; offset?: number }>()
  const current = live
    ? sections.find((s) => s.fn && s.fn === live.target?.fn)
    : sections.find((s) => id(s) === cursor?.id)
  function jump(to?: Section, offset?: number) {
    if (live)
      live.open(
        sections[0].dialect === 'ign' ? 'ign IR' : 'Bytecode',
        to?.fn ? { fn: to.fn, offset } : undefined,
      )
    else setCursor(to ? { id: id(to), offset } : undefined)
  }
  function creationSite(target: Section) {
    for (const parent of groups.get(scope(target))!.values()) {
      const site = parent.lines.find(
        (l) => !l.constant && l.closure === target.fn,
      )
      if (site) return { parent, offset: site.offset }
    }
  }
  const site = current?.fn && creationSite(current)
  const declaration = live?.declaration
  return (
    <div className="ir expression-listing page fill">
      <div className="bar presentation-tools">
        {sections.length > 1 && format === 'Listing' ? (
          <select
            aria-label={ctk ? 'CTK program' : 'Listing section'}
            value={current ? id(current) : ''}
            onChange={(e) =>
              jump(sections.find((s) => id(s) === e.target.value))
            }
          >
            <option value="">
              {ctk ? 'All programs' : 'All sections'} · {sections.length}
            </option>
            {sections.map((s) => (
              <option key={id(s)} value={id(s)}>
                {s.name} · {s.dialect}
                {s.path === '$' ? '' : ' · ' + s.path}
              </option>
            ))}
          </select>
        ) : null}
        {format === 'Listing' && site && (
          <button
            className="ir-parent"
            title={'Show where ' + current?.fn + ' is created'}
            onClick={() => jump(site.parent, site.offset)}
          >
            ← @{site.parent.fn}
          </button>
        )}
        {format === 'Listing' && live && (
          <small className="ir-guide">
            {sections[0].dialect === 'ign'
              ? '@ → bytecode · select an op to trace'
              : '@ → ign IR · L → source'}
          </small>
        )}
        {ctk && format === 'Listing' && (
          <small>Click to trace inputs and uses</small>
        )}
        {sections.length === 1 ? <Heading section={sections[0]} /> : <i />}
        <div className="ir-format" role="group" aria-label="Display format">
          {['Listing', 'YAML'].map((k) => (
            <button
              key={k}
              aria-pressed={format === k}
              className={format === k ? 'primary' : ''}
              onClick={() => setFormat(k)}
            >
              {k}
            </button>
          ))}
        </div>
      </div>
      {format === 'Listing' && current?.fn && live && declaration && (
        <button
          className="ir-declaration"
          title={'Open declaration in ' + declaration.file}
          onClick={() => live.open('JSX', { fn: current.fn! })}
        >
          <b>
            {declaration.file} L{declaration.line}
          </b>
          <InstructionText text={declaration.text} />
        </button>
      )}
      {format === 'YAML' ? (
        <Source value={value} />
      ) : (
        <div className="rows fill" key={current ? id(current) : ''}>
          {(current ? [current] : sections).map((s) =>
            !current && sections.length > 1 && s.fn ? (
              <div key={id(s)} className="program-section">
                <button
                  className="blockLabel"
                  onClick={() => jump(s)}
                >
                  <span aria-hidden="true">▸</span>
                  <Heading section={s} calls={live?.calls.get(s.fn)} />
                </button>
              </div>
            ) : (
              <Listing
                section={s}
                key={id(s)}
                grouped={sections.length > 1}
                functions={groups.get(scope(s))!}
                jump={jump}
                live={live}
                offset={
                  current === s
                    ? live
                      ? live.target?.offset
                      : cursor?.offset
                    : undefined
                }
              />
            ),
          )}
        </div>
      )}
    </div>
  )
}

export const Code = memo(function Code({
  value,
  live,
  sourceLine,
  js = false,
}: {
  value: any
  js?: boolean
  live?: LiveListing
  sourceLine?: number
}) {
  const sections = useMemo(() => (js ? [] : presentations(value)), [js, value])
  if (!sections.length)
    return <Source value={value} js={js} sourceLine={sourceLine} />
  return <Presented sections={sections} value={value} live={live} />
})

// Keep one CodeMirror history and cursor per open file, scoped to this project.
export function SourceEditor({
  path,
  builder,
  project,
  edit,
  docs,
  diagnostic,
}) {
  const [tabs, setTabs] = useState<string[]>([path])
  useEffect(() => {
    setTabs((previous) =>
      [...new Set([...previous, path])].filter(
        (file) => file === builder || Object.hasOwn(project.files, file),
      ),
    )
  }, [path, builder])
  const sites = useMemo(
    () =>
      diagnostic?.line
        ? {
            issue: { lines: [diagnostic.line], cols: [diagnostic.column ?? 1] },
          }
        : {},
    [diagnostic],
  )
  return (
    <>
      {tabs.map((file) => (
        <div
          className="editor"
          style={{ height: '100%' }}
          key={file}
          hidden={path !== file}
        >
          <Editor
            js
            language={packageLanguage}
            label={'Source · ' + file}
            text={file === builder ? project.code : (project.files[file] ?? '')}
            edit={(text) => {
              if (path === file) edit(text)
            }}
            docs={docs}
            sites={diagnostic?.file === file ? sites : {}}
            site="issue"
            pick={() => {}}
          />
        </div>
      ))}
    </>
  )
}
