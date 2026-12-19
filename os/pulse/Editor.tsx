import type { SyntaxNode } from '@lezer/common'
import { useEffect, useRef } from 'react'
import { EditorView, basicSetup } from 'codemirror'
import { EditorState, StateEffect, StateField } from '@codemirror/state'
import { Decoration, hoverTooltip } from '@codemirror/view'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import {
  syntaxTree,
  ensureSyntaxTree,
  HighlightStyle,
  syntaxHighlighting,
} from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { autocompletion } from '@codemirror/autocomplete'
import { reference } from './builder'

const mark = StateEffect.define<number[]>()
const highlight = StateField.define({
  create: () => Decoration.none,
  update(old, tr) {
    for (const e of tr.effects)
      if (e.is(mark))
        return Decoration.set(
          e.value.map((pos) =>
            Decoration.line({ class: 'trace-line' }).range(pos),
          ),
          true,
        )
    return tr.docChanged ? Decoration.none : old
  },
  provide: (f) => EditorView.decorations.from(f),
})
const style = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--violet)' },
  { tag: tags.string, color: 'var(--green)' },
  { tag: [tags.number, tags.bool], color: 'var(--rust)' },
  { tag: tags.propertyName, color: 'var(--blue)' },
  { tag: tags.comment, color: 'var(--ink-2)', fontStyle: 'italic' },
])
// Read actual JSON property positions, including compact or reordered objects.
function wireSites(state: EditorState) {
  const map = new Map<string, ReturnType<typeof syntaxTree>['topNode']>()
  const tree =
    ensureSyntaxTree(state, state.doc.length, 100) ?? syntaxTree(state)
  const prop = (obj, k) =>
    obj
      ?.getChildren('Property')
      .find(
        (p) =>
          JSON.parse(state.sliceDoc(p.firstChild.from, p.firstChild.to)) === k,
      )?.lastChild
  const name = (obj) => {
    const n = prop(obj, 'name')
    return JSON.parse(state.sliceDoc(n.from, n.to))
  }
  try {
    for (const fn of prop(tree.topNode.firstChild, 'functions').getChildren(
      'Object',
    )) {
      for (const b of prop(fn, 'blocks').getChildren('Object')) {
        const prefix = name(fn) + '/' + name(b) + '/'
        prop(b, 'ops')
          .getChildren('Object')
          .forEach((op, i) => map.set(prefix + i, op))
        map.set(prefix + 'term', prop(b, 'term'))
      }
    }
  } catch {
    /* an unfinished draft has no accepted source spans */
  }
  return map
}
export function Editor(props) {
  const host = useRef<HTMLDivElement>(null),
    view = useRef<EditorView>(null),
    latest = useRef(props),
    ranges = useRef(new Map())
  latest.current = props
  useEffect(() => {
    function declarations() {
      return {
        ...reference,
        ...Object.fromEntries(
          latest.current.docs.map((d) => [
            d.name,
            d.info.summary ??
              d.info.signature ??
              d.info.title ??
              'Project symbol',
          ]),
        ),
      }
    }
    const cm = new EditorView({
      parent: host.current!,
      doc: props.text,
      extensions: [
        basicSetup,
        EditorState.readOnly.of(!!props.readOnly),
        EditorView.editable.of(!props.readOnly),
        props.language ?? (props.js ? javascript() : json()),
        syntaxHighlighting(style),
        highlight,
        EditorView.contentAttributes.of({
          'aria-label':
            props.label ?? (props.js ? 'JavaScript program' : 'Pulse JSON'),
        }),
        autocompletion({
          override: [
            (ctx) => {
              if (!latest.current.js) return null
              const word = ctx.matchBefore(/[\w$]*/)
              if (
                !word ||
                (!ctx.explicit &&
                  word.from === word.to &&
                  ctx.state.sliceDoc(Math.max(0, ctx.pos - 1), ctx.pos) !== '.')
              )
                return null
              return {
                from: word.from,
                options: Object.entries(declarations()).map(
                  ([label, info]) => ({
                    label,
                    type: 'method',
                    info: String(info),
                  }),
                ),
              }
            },
          ],
        }),
        hoverTooltip((v, pos) => {
          const word = v.state.wordAt(pos)
          if (!word) return null
          const help = declarations()[v.state.sliceDoc(word.from, word.to)]
          if (typeof help !== 'string') return null
          return {
            pos: word.from,
            end: word.to,
            create() {
              const dom = document.createElement('div')
              dom.textContent = help
              return { dom }
            },
          }
        }),
        EditorView.updateListener.of((update) => {
          if (
            update.docChanged &&
            update.state.doc.toString() === latest.current.text
          )
            return
          if (update.docChanged) {
            latest.current.edit(update.state.doc.toString())
            return
          }
          if (update.selectionSet && update.view.hasFocus) {
            const pos = update.state.selection.main.head,
              line = update.state.doc.lineAt(pos)
            const hits = [...ranges.current].filter(([, spans]) =>
              spans.some((s) => s.from <= pos && s.to >= pos),
            )
            const same = [...ranges.current].filter(([, spans]) =>
              spans.some((s) => s.from >= line.from && s.from <= line.to),
            )
            const width = ([, spans]) =>
              Math.min(
                ...spans
                  .filter((s) => s.from <= pos && s.to >= pos)
                  .map((s) => s.to - s.from),
              )
            const list = hits.length
              ? hits.reverse().sort((a, b) => width(a) - width(b))
              : same.reverse()
            if (list.length)
              queueMicrotask(() =>
                latest.current.pick(list.map(([key]) => key)),
              )
          }
        }),
      ],
    })
    view.current = cm
    return () => cm.destroy()
  }, [props.js, props.preset, props.language])
  useEffect(() => {
    const cm = view.current!
    if (cm.state.doc.toString() !== props.text)
      cm.dispatch({
        changes: { from: 0, to: cm.state.doc.length, insert: props.text },
      })
  }, [props.text])
  useEffect(() => {
    const cm = view.current!,
      state = cm.state
    const map = new Map()
    if (props.js) {
      for (const [key, s] of Object.entries(props.sites) as any) {
        const spans: any[] = []
        s.lines.forEach((l, i) => {
          if (l < 1 || l > state.doc.lines) return
          const line = state.doc.line(l),
            pos = Math.min(line.to, line.from + s.cols[i] - 1)
          let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1)
          while (node && node.name !== 'CallExpression') node = node.parent
          spans.push(node ? { from: node.from, to: node.to } : line)
        })
        map.set(key, spans)
      }
    } else if (props.ready)
      for (const [key, span] of wireSites(state))
        map.set(key, [
          {
            ...span,
            from: span.from,
            to: span.to,
            mark: span.getChild('Property')?.from ?? span.from,
          },
        ])
    ranges.current = map
  }, [props.sites, props.ready, props.js])
  useEffect(() => {
    const cm = view.current!,
      spans = ranges.current.get(props.site) ?? []
    const lines = [
      ...new Set<number>(
        spans.map((s) => cm.state.doc.lineAt(s.mark ?? s.from).from),
      ),
    ]
    const effects: any[] = [mark.of(lines)]
    if (lines.length && !cm.hasFocus)
      effects.push(EditorView.scrollIntoView(lines[0], { y: 'nearest' }))
    cm.dispatch({ effects })
  }, [props.site, props.sites, props.js])
  return <div className="sourceEditor" ref={host} />
}
