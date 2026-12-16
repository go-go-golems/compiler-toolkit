import { useEffect, useRef, useState } from 'react'
import { EditorView, basicSetup } from 'codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import MarkdownIt from 'markdown-it'

function decoded(raw) {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export function useFiles(ctx) {
  const [entries, set] = useState<any[]>([])
  useEffect(() => {
    let live = true
    const update = () =>
      ctx
        .call('files', 'list', { all: true })
        .then(({ rows }) => {
          if (live) set(rows)
        })
        .catch((e) => {
          if (live) console.error(e)
        })
    update()
    const stop = ctx.watch('files', 'watch', update)
    return () => {
      live = false
      stop()
    }
  }, [ctx])
  return entries
}
export const association = (n) =>
  n.kind === 'directory'
    ? 'Files'
    : n.mime.startsWith('image/')
      ? 'Image Viewer'
      : n.mime.startsWith('audio/')
        ? 'Music Player'
        : n.name.endsWith('.md')
          ? 'Markdown'
          : 'Code Editor'
const md = new MarkdownIt({ html: false, linkify: false })
// Strip resource URLs before creating DOM. No author-provided requests.
for (const [rule, attr] of [
  ['image', 'src'],
  ['link_open', 'href'],
]) {
  const render =
    md.renderer.rules[rule] ??
    ((tokens, i, opts, env, self) => self.renderToken(tokens, i, opts))
  md.renderer.rules[rule] = (tokens, i, ...args) => {
    const t = tokens[i],
      k = t.attrIndex(attr)
    if (k >= 0) t.attrs![k][0] = 'data-link'
    return render(tokens, i, ...args)
  }
}
export function Preview({ text, base, ctx, navigate }) {
  const ref = useRef<HTMLDivElement>(null)
  const route = useRef(navigate)
  route.current = navigate
  useEffect(() => {
    const el = ref.current!
    let live = true
    const urls: string[] = []
    const draw = () => {
      el.innerHTML = md.render(text)
      for (const a of el.querySelectorAll('a')) {
        a.href = '#'
        a.onclick = (e) => {
          e.preventDefault()
          route.current(a.dataset.link)
        }
      }
      for (const img of el.querySelectorAll('img')) {
        const raw = img.dataset.link
        if (!raw || raw.includes(':') || raw.startsWith('//')) continue
        ctx
          .call('files', 'resolve', { base, path: decoded(raw) })
          .then((n) =>
            n.mime === 'image/png'
              ? ctx.call('files', 'read', { id: n.id })
              : null,
          )
          .then((n) => {
            if (live && n && el.contains(img)) {
              const url = URL.createObjectURL(n.blob)
              urls.push(url)
              img.src = url
            }
          })
          .catch(() => {
            img.alt = 'Image unavailable'
          })
      }
    }
    const refresh = () => {
      urls.splice(0).forEach((u) => URL.revokeObjectURL(u))
      draw()
    }
    draw()
    const off = ctx.watch('files', 'watch', refresh)
    return () => {
      live = false
      off()
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [text, base, ctx])
  return <article ref={ref} className="paper fill" />
}
export function TextEditor({ initial, name, change, editor }) {
  const host = useRef<HTMLDivElement>(null),
    latest = useRef(change)
  latest.current = change
  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      doc: initial,
      extensions: [
        basicSetup,
        EditorView.lineWrapping,
        ...(name.endsWith('.js')
          ? [javascript()]
          : name.endsWith('.json')
            ? [json()]
            : []),
        EditorView.updateListener.of((t) => {
          if (t.docChanged) latest.current(t.state.doc.toString())
        }),
      ],
    })
    editor.current = view
    return () => view.destroy()
  }, [])
  return <div className="editor" ref={host} />
}
