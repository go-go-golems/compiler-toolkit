import { useState, useRef, useEffect } from 'react'
import { Editor } from '../Editor'
import { authorDocs, printJS } from './author'
import { spawn, call } from './host'

export function Source({ kind, text, installed, draft, children }) {
  const [js, toggle] = useState(false)
  const [drafts, save] = useState<
    Record<string, { code: string; base: string }>
  >({})
  const [message, notify] = useState('')
  const [running, setRunning] = useState(false)
  const current = drafts[kind]
  const job = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      job.current?.abort()
      setRunning(false)
    },
    [kind, text],
  )
  useEffect(() => notify(''), [kind])
  const edit = (code: string) =>
    save({ ...drafts, [kind]: { code, base: current?.base ?? text } })
  const generate = () => {
    try {
      return printJS(kind, text)
    } catch {
      return (
        '// JSON draft could not be read. Showing installed source.\n' +
        printJS(kind, installed)
      )
    }
  }
  const code = js ? (current?.code ?? generate()) : ''
  async function build() {
    const ac = new AbortController()
    job.current = ac
    setRunning(true)
    let worker: Worker | undefined
    try {
      worker = await spawn(
        'author',
        '\nself.start((patch)=>{\n' + code + '\n})',
      )
      const result = await call(worker, null, ac.signal)
      if (ac.signal.aborted) return
      save({ ...drafts, [kind]: { code, base: result.text } })
      draft(result.text)
      toggle(false)
      notify(result.summary)
    } catch (e) {
      if (!ac.signal.aborted) notify(String(e))
    } finally {
      worker?.terminate()
      if (!ac.signal.aborted) setRunning(false)
    }
  }
  return (
    <>
      <div className="tools">
        <button
          className={'btn ' + (js ? 'solid' : '')}
          onClick={() => toggle(true)}
        >
          JavaScript
        </button>
        <button
          className={'btn ' + (!js ? 'solid' : '')}
          onClick={() => toggle(false)}
        >
          JSON
        </button>
        {!js && message && <span>{message}</span>}
        {js && (
          <>
            <button
              className="btn"
              disabled={running}
              onClick={() => {
                save({ ...drafts, [kind]: { base: text, code: generate() } })
                notify('')
              }}
            >
              From JSON
            </button>
            <button className="btn solid" disabled={running} onClick={build}>
              Build JSON
            </button>
          </>
        )}
      </div>
      {js ? (
        <>
          <div className="readout">
            {message ||
              (current && current.base !== text
                ? 'JSON changed. From JSON replaces your JS draft.'
                : 'Run trusted JS only · Build replaces the JSON draft')}
          </div>
          <Editor
            key={kind}
            readOnly={running}
            js
            preset={kind + running}
            text={code}
            edit={edit}
            docs={authorDocs(kind)}
            sites={{}}
            pick={() => {}}
          />
        </>
      ) : (
        children
      )}
    </>
  )
}
