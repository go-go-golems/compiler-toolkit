import { instrumentPrograms, viewExamples } from './views'
import { textLens, lensFiles } from './text-lens'
import { desktopApps, desktopFiles } from './desktop-apps'
import notes from './ScoreNotes.jsx' with { type: 'text' }
// @ts-expect-error esbuild loads this named entry as text.
import pictures from './Pictures.js' with { type: 'text' }
export const exampleFiles: Record<string, Record<string, string>> = {
  ...desktopFiles,
  'Score Notes': { 'ScoreNotes.jsx': notes as unknown as string },
  'Picture Summary': { 'Pictures.js': pictures },
  'Text Lens': lensFiles,
}
export const examples = {
  ...desktopApps,
  'Score Notes': `const {app} = PatchSDK
publish(app("local.writer").title("Score Notes")
 .window("main", {title:"Score Notes",width:620,height:570})
 .require("builder",{iface:"builder/1",source:"builtin:builder",rights:["project"]})
 .require("backend",{iface:"actor/1",source:"builtin:actor",rights:["listProjects","saveProject","loadProject"]})
 .require("llm",{iface:"llm/1",source:"builtin:llm",rights:["limits","signIn","generate","json"]})
 .react("main",{entry:"ScoreNotes.jsx",files}).build())`,
  'Picture Summary': `const { app, contract } = PatchSDK
const description = contract("pictures")
  .doc({title:"Picture Summary",summary:"Summarize the connected image directory."})
  .method("summarize", m => m.takes("unit").returns("{serial, count, bytes}")
    .doc(x => ({title:x.name, summary:"Count images and total their sizes."}))).build()
publish(app("local.pictures").debug().title("Picture Summary")
 .require("files",{iface:"directory/1",source:"builtin:files",rights:["list"]})
 .service("pictures",{entry:"Pictures.js",files,methods:["summarize"],description}).build())`,
  'Art Tools': viewExamples['Art Tools'],
  'Text Lens': textLens,
  Counter: `const { app } = PatchSDK
publish(app("local.counter").title("Counter")
  .window("main", { title: "Counter", width: 360, height: 260 })
  .react("main", \`
function Counter() {
  const [count, setCount] = React.useState(0)
  return <div className="ctk-counter">
    <small>COUNT</small>
    <strong>{count}</strong>
    <div className="line">
      <button onClick={() => setCount(0)}>Reset</button>
      <button className="primary" onClick={() => setCount(n => n + 1)}>Increment</button>
    </div>
  </div>
}
publish(Counter)
\`).build())`,
  Inventory: `const { app } = PatchSDK
publish(app("local.inventory").title("Inventory")
  .window("main", { title:"Inventory", width:640, height:490 })
  .require("storage", { iface:"directory/1", source:"builtin:files",
    rights:["watch","resolve","readText","createFile","write"] })
  .require("dialog", { iface:"dialogs/1", source:"builtin:dialogs", rights:["confirm"] })
  .react("main", \`
const { useState, useEffect, useRef } = React

function Inventory({ os }) {
  const [rows, setRows] = useState([{id:1, name:"Synth cable"}, {id:2, name:"Headphones"}])
  const [text, setText] = useState("")
  const [filter, setFilter] = useState("")
  const [status, setStatus] = useState("Ready")
  const [changes, setChanges] = useState(0)
  const next = useRef(3)
  const doc = useRef(null)
  const busy = status === "Loading…" || status === "Saving…"

  useEffect(() => os.watch("storage", "watch", () => setChanges(n => n+1)), [os])

  function add() {
    if (!text.trim() || rows.length >= 100) return
    setRows(rows.concat({id:next.current++, name:text.trim()}))
    setText("")
    setStatus("Edited")
  }
  async function remove(row) {
    try {
      const reply = await os.call("dialog", "confirm", {message:"Remove " + row.name + "?"})
      if (reply.confirmed) {
        setRows(list => list.filter(item => item.id !== row.id))
        setStatus("Edited")
      }
    } catch (error) { setStatus(String(error)) }
  }
  async function save() {
    setStatus("Saving…")
    try {
      const text = JSON.stringify(rows)
      const file = doc.current
      doc.current = file
        ? await os.call("storage", "write", {id:file.id, expectedRev:file.contentRev, text})
        : await os.call("storage", "createFile", {name:"Inventory.json", text})
      setStatus("Saved")
    } catch (error) { setStatus(String(error)) }
  }
  async function load() {
    setStatus("Loading…")
    try {
      const entry = await os.call("storage", "resolve", {base:"root", path:"Inventory.json"})
      const file = await os.call("storage", "readText", {id:entry.id})
      const list = JSON.parse(file.text)
      const ids = new Set()
      if (!Array.isArray(list) || list.length > 100) throw Error("Invalid inventory")
      list.forEach(item => {
        if (!Number.isSafeInteger(item.id) || ids.has(item.id) ||
            typeof item.name !== "string" || item.name.length > 80) throw Error("Invalid inventory item")
        ids.add(item.id)
      })
      next.current = list.reduce((n, item) => Math.max(n, item.id+1), 1)
      doc.current = file
      setRows(list)
      setStatus("Loaded")
    } catch (error) { setStatus(String(error)) }
  }

  const shown = rows.filter(row => row.name.toLowerCase().includes(filter.toLowerCase()))
  return <div className="page inventory">
    <div className="bar">
      <strong>Inventory.json</strong><i/>
      <button disabled={busy} onClick={load}>Load</button>
      <button disabled={busy} className="primary" onClick={save}>Save</button>
    </div>
    <div className="line entry">
      <input aria-label="New item" placeholder="New item" maxLength={80} value={text}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter" && !busy) add() }}/>
      <button disabled={busy || !text.trim() || rows.length >= 100} onClick={add}>Add</button>
      <input aria-label="Filter" placeholder="Filter items" value={filter}
        onChange={e => setFilter(e.target.value)}/>
    </div>
    <div className="fill">
      {shown.map(row => <div key={row.id} className="line item">
        <small>#{row.id}</small>{row.name}<i/>
        <button disabled={busy} onClick={() => remove(row)}>Remove</button>
      </div>)}
      {!shown.length && <p>No matching items</p>}
    </div>
    <output className="line"><b>{status}</b><i/>{shown.length} / {rows.length} items · {changes} directory {changes === 1 ? "update" : "updates"}</output>
  </div>
}
publish(Inventory)
\`).build())`,

  'Synth Studio': `${instrumentPrograms}
publish(app("local.studio").title("Synth Studio")
  .window("main", { title:"Synth Studio", width:880, height:564 })
  .require("audio", { iface:"synth/1", source:"builtin:synth",
    rights:["scope","play","stop","setParam"] })
  .program("display", display).program("line", pattern)
  .react("main", \`
const { useState, useRef } = React
const initial = \${JSON.stringify(notes)}

function Step({ note, edit }) {
  return <div className="layout column">
    <button aria-pressed={note.on} className={note.on ? "primary" : ""}
      onClick={() => edit({on:!note.on})}>{note.id}</button>
    <input type="number" aria-label="Pitch" min={0} max={127} value={note.midi}
      onChange={e => edit({midi:e.target.value === "" ? "" : Number(e.target.value)})}/>
  </div>
}

function Studio({ os }) {
  const [notes, setNotes] = useState(initial)
  const [wave, setWave] = useState("saw")
  const [bpm, setBpm] = useState(112)
  const [tone, setTone] = useState(0.22)
  const [status, setStatus] = useState("Ready")
  const transport = useRef(0)
  function send(method) {
    const token = ++transport.current
    const args = method === "play"
      ? {score:os.program("line"), params:{notes,wave}, tone, bpm} : {}
    setStatus(method === "play" ? "Preparing…" : "Stopping…")
    os.call("audio", method, args).then(reply => {
      if (transport.current === token) setStatus(reply.status)
    }).catch(e => { if (transport.current === token) setStatus(String(e)) })
  }
  function edit(id, patch) {
    setNotes(rows => rows.map(row => row.id === id ? {...row, ...patch} : row))
    setStatus("Press Play to apply")
  }
  function changeTone(value) {
    setTone(value)
    os.call("audio", "setParam", {value}).catch(e => setStatus(String(e)))
  }
  const valid = notes.every(n => Number.isInteger(n.midi) && n.midi >= 0 && n.midi <= 127)
  return <div className="package instrument">
    <div className="line">
      <button className="primary" disabled={!valid} onClick={() => send("play")}>▶ Play</button>
      <button onClick={() => send("stop")}>Stop</button>
      <i/><small>{valid ? status : "Enter MIDI pitches from 0 to 127"}</small>
    </div>
    <os.Scope name="display"/>
    <div className="layout row">
      <label>Wave<select value={wave} onChange={e => {setWave(e.target.value);setStatus("Press Play to apply")}}>
        {["saw","square","triangle","sine"].map(w => <option key={w}>{w}</option>)}
      </select></label>
      <label>BPM<input type="range" min={60} max={190} value={bpm}
        onChange={e => {setBpm(Number(e.target.value));setStatus("Press Play to apply")}}/><b>{bpm}</b></label>
      <label>Tone<input type="range" min={0.01} max={1} step={0.01} value={tone}
        onChange={e => changeTone(Number(e.target.value))}/><b>{tone.toFixed(2)}</b></label>
    </div>
    <small>16 STEPS &nbsp; / &nbsp; Toggle a gate above its MIDI pitch</small>
    <div className="matrix">{notes.map(note =>
      <Step key={note.id} note={note} edit={patch => edit(note.id, patch)}/>
    )}</div>
  </div>
}
publish(Studio)
\`).build())`,
}
