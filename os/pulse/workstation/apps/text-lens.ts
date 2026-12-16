// The strings below are the editable files in the shipped App Studio example.
const main = String.raw`import { useEffect, useMemo, useState } from "react"
import { listTexts } from "./storage.js"

function Line({ line, query }) {
  const i = query ? line.text.toLowerCase().indexOf(query) : -1
  const end = i + query.length
  const heading = line.text.startsWith("#")
  return <div style={{display:"flex", gap:16, padding:"2px 0"}}>
    <small style={{minWidth:"4ch", textAlign:"right", userSelect:"none"}}>{line.number}</small>
    <code style={{whiteSpace:"pre-wrap", overflowWrap:"anywhere",
      color:heading ? "var(--blue)" : "var(--ink)", fontWeight:heading ? 650 : 400}}>
      {i < 0 ? line.text : <>{line.text.slice(0,i)}<mark style={{background:"var(--ink)",
        color:"var(--bg)"}}>{line.text.slice(i,end)}</mark>{line.text.slice(end)}</>}
    </code>
  </div>
}

export default function TextLens({ os }) {
  const [files, setFiles] = useState([])
  const [doc, setDoc] = useState(null)
  const [find, setFind] = useState("")
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState(true)
  const [status, setStatus] = useState("Reading folder…")
  const query = find.toLowerCase()
  const lines = useMemo(() => doc ? doc.matches(query) : [], [doc,query])
  // Two screens of single-spaced lines at the initial window height.
  const rows = 24
  const start = page * rows

  async function open(id) {
    setBusy(true)
    setPage(0)
    setDoc(null)
    try {
      if (!id) {
        setStatus("Reading folder…")
        const choices = await listTexts(os)
        setFiles(choices)
        const selected = choices.find(f => f.id === doc?.id)
          || choices.find(f => f.name === "Welcome.md") || choices[0]
        if (!selected) {
          setStatus("No text files. Save a note in this folder and refresh.")
          return
        }
        id = selected.id
      }
      setStatus("Loading text…")
      const file = await os.call("storage", "readText", { id })
      const { Preview } = await import("./preview.js")
      setDoc(new Preview(file))
    } catch (e) {
      setStatus(String(e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => { open() }, [os])

  return <div className="page">
    <div className="bar">
      <button className="primary" disabled={busy} onClick={() => open()}>↻ Refresh</button>
      <i/>
      <input type="search" aria-label="Find in file" placeholder="Find in file"
        style={{flex:"1 1 140px"}} value={find}
        onChange={e => { setFind(e.target.value); setPage(0) }}/>
    </div>
    <div className="splitter" style={{flex:1}}>
      <div className="places" style={{width:"clamp(116px,26%,230px)"}}>
        <small>TEXT FILES · {files.length}</small>
        {files.map(file => <button key={file.id} title={file.path} disabled={busy}
          aria-pressed={doc?.id === file.id} onClick={() => open(file.id)}
          style={{overflowWrap:"anywhere"}}>{file.path}</button>)}
      </div>
      <div className="fill" key={[doc?.id,find,page].join("/")} style={{padding:"16px 18px"}}>
        {!doc ? <p role="status">{status}</p> : <>
          <div style={{fontSize:21, fontWeight:650, letterSpacing:"-.02em", overflowWrap:"anywhere"}}>{doc.name}</div>
          <small>{doc.length} lines · {doc.words} words · {doc.size} bytes · revision {doc.rev}</small>
          <div style={{borderTop:"1px solid var(--line)", marginTop:14, paddingTop:10}}>
            {lines.slice(start,start+rows).map(line => <Line key={line.number} line={line} query={query}/>)}
            {!lines.length && <p>{query ? "No matching lines" : "Empty file"}</p>}
          </div>
        </>}
      </div>
    </div>
    <output className="line" aria-live="polite">
      <span style={{color:"var(--green)"}}>Read only</span><i/>
      {doc && <span>{lines.length ? start+1 : 0}–{Math.min(start+rows,lines.length)} / {lines.length}
        {query ? " matching" : ""} {lines.length === 1 ? "line" : "lines"}</span>}
      {lines.length > rows && <>
        <button disabled={!page} onClick={() => setPage(page-1)}>Previous</button>
        <button disabled={start+rows >= lines.length} onClick={() => setPage(page+1)}>Next</button>
      </>}
    </output>
  </div>
}`

const storage = String.raw`async function* pages(os) {
  let cursor = null
  do {
    const page = await os.call("storage", "list", { all:true, cursor, limit:64 })
    yield page.rows
    cursor = page.cursor
  } while (cursor)
}

export async function listTexts(os) {
  const folders = new Map()
  const files = []
  for await (const entries of pages(os)) {
    for (const file of entries) {
      if (file.kind === "directory") folders.set(file.id, file)
      else if (file.mime.startsWith("text/") || file.mime === "application/json"
        || /\.(md|txt|js|jsx|ts|tsx|json|csv|yaml|yml|css|html)$/i.test(file.name)) files.push(file)
    }
  }
  return files.map(file => {
    let path = file.name
    let parent = folders.get(file.parent)
    while (parent) {
      path = parent.name + "/" + path
      parent = folders.get(parent.parent)
    }
    return { id:file.id, name:file.name, path }
  }).sort((a,b) => a.path.localeCompare(b.path))
}`

const preview = String.raw`export class Preview {
  #lines
  constructor(file) {
    this.id = file.id
    this.name = file.name
    this.size = file.size
    this.rev = file.contentRev
    this.words = (file.text.match(/\S+/g) || []).length
    const lines = file.text.split(/\r?\n/)
    if (lines[lines.length-1] === "") lines.pop()
    this.#lines = lines.map((text,i) => ({ text, number:i+1 }))
  }
  get length() { return this.#lines.length }
  matches(query) {
    return query ? this.#lines.filter(line => line.text.toLowerCase().includes(query)) : this.#lines
  }
}`

export const lensFiles = {
  'main.jsx': main,
  'storage.js': storage,
  'preview.js': preview,
}
export const textLens = `const { app } = PatchSDK
publish(app("local.text-lens").title("Text Lens")
  .window("main", { title:"Text Lens", width:784, height:520 })
  .require("storage", { iface:"directory/1", source:"builtin:files",
    rights:["list","readText"] })
  .react("main", {
    entry: "main.jsx",
    files
  }).build())`
