import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { configureStore, createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import { Provider, useSelector } from 'react-redux';
import { changedMemory, unpack } from '@go-go-golems/ctk-courier/replay';
import type { Call, Frame, State } from '@go-go-golems/ctk-courier';
import { Trace } from './trace.ts';
import type { Recording, Run, Stop } from './trace.ts';

const records: Recording[] = unpack(document.getElementById('recordings')!.textContent!);
const pad = (n: number) => String(n).padStart(2, '0');
const hex = (n: number) => n.toString(16).padStart(2, '0');
const callText = ({ op, args }: Call) => op + '(' + args.join(', ') + ')';
const result = (run: Run) => run.reason ?? (run.results?.join(', ') || 'void');
const bytesText = (data: Uint8Array) => new TextDecoder().decode(data);

const player = createSlice({
  name: 'player',
  initialState: { process: 0, n: 1, playing: false },
  reducers: {
    select: (_, { payload }: PayloadAction<number>) => ({ process: payload, n: 1, playing: false }),
    seek: (s, { payload }: PayloadAction<number>) => { s.n = payload; s.playing = false; },
    play: (s, { payload }: PayloadAction<number>) => {
      if (s.n === payload) s.n = 1;
      s.playing = !s.playing;
    },
    tick: (s, { payload }: PayloadAction<number>) => {
      s.n = Math.min(s.n + 1, payload);
      if (s.n === payload) s.playing = false;
    },
  },
});
const store = configureStore({ reducer: player.reducer });
const usePlayer = () => useSelector((s: ReturnType<typeof store.getState>) => s);
const seek = (n: number) => store.dispatch(player.actions.seek(n));

function Controls({ run }: { run: Run }) {
  const { playing, n } = usePlayer();
  const last = run.stops.length;
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => store.dispatch(player.actions.tick(last)), 1000);
    return () => clearInterval(timer);
  }, [playing, last]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element).closest('input,select') || e.altKey || e.metaKey || e.ctrlKey) return;
      const to = new Map([['ArrowLeft', n - 1], ['ArrowRight', n + 1], ['Home', 1], ['End', last]]).get(e.key);
      if (to !== undefined) {
        e.preventDefault();
        seek(Math.max(1, Math.min(last, to)));
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [last, n]);
  return <div className="controls">
    <button aria-label="Previous request" disabled={n <= 1} onClick={() => seek(n - 1)}>❮</button>
    <button className="play" disabled={last < 2} aria-label={playing ? 'Pause' : 'Play'}
      onClick={() => store.dispatch(player.actions.play(last))}>{playing ? 'Ⅱ' : '▶'}</button>
    <button aria-label="Next request" disabled={n >= last} onClick={() => seek(n + 1)}>❯</button>
    <input type="range" aria-label="Request" min="1" max={last} value={n} onChange={e => seek(e.target.valueAsNumber)}/>
    <code>{pad(n)} <span>/ {pad(last)}</span></code>
  </div>;
}

function Timeline({ run }: { run: Run }) {
  const { n } = usePlayer();
  useEffect(() => {
    document.querySelector('.events [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [run, n]);
  return <nav aria-label="Recorded requests">
    <div className="eyebrow">Requests <span>{run.stops.length}</span></div>
    <div className="events">{run.stops.map((s, i) => {
      const owner = s.owner;
      const boundary = i === 0 || owner?.generation !== run.stops[i - 1].owner?.generation;
      return <div key={s.n}>
        {boundary && <div className="node">{owner ? <>● &nbsp;{owner.node}<span>gen {owner.generation}</span></> : s.n === run.fork ? '⑂  Local fork' : 'Unanswered'}</div>}
        <button aria-current={s.n === n ? 'step' : undefined} onClick={() => seek(s.n)}>
          <span>{pad(s.n)}</span><code>{callText(s.call)}</code>
          <small title={s.saved ?? 'Reply'}>{s.n === run.fork ? '⑂' : s.answer?.results.join(', ') || (s.answer ? '·' : '?')}</small>
        </button>
      </div>;
    })}</div>
  </nav>;
}

function Stack({ frames }: { frames: Frame[] }) {
  return <section>
    <div className="eyebrow">Call stack <span>{frames.length} {frames.length === 1 ? 'frame' : 'frames'} · outermost first</span></div>
    {frames.map(({ site, values }, i) => <details className="frame" key={i} open>
      <summary><small>{pad(i)}</small> <code>{site.name}</code>
        <span>{site.kind === 'request' ? site.op : 'caller'} · {values.length} saved</span></summary>
      {values.length ? <table><thead><tr><th>Field</th><th>Type</th><th>Defined by</th><th>Word</th></tr></thead>
        <tbody>{site.keeps.map((field, j) => <tr key={j}>
          <td>{field.name}</td><td>{field.type}</td><td>{field.of}</td><td>{String(values[j])}</td>
        </tr>)}</tbody></table> : <p>No live values across this call.</p>}
    </details>)}
  </section>;
}

function Memory({ trace, state }: { trace: Trace; state: State }) {
  const runs = changedMemory(trace.guest, state.memory);
  return <section>
    <div className="eyebrow">Guest memory <span>{state.memory.length.toLocaleString()} bytes</span></div>
    {runs.length ? <>
      <p>Changed words since entry, in guest address order</p>
      {runs.map(([offset, data]) => <div className="bytes" key={offset}>
        <b>0x{hex(offset).padStart(8, '0')}</b>
        <code>{Array.from(data, hex).join(' ')}</code>
        <pre>{bytesText(data).replaceAll('\0', '·')}</pre>
      </div>)}
    </> : <p>{state.memory.length ? 'No changed words.' : 'This guest declares no memory.'}</p>}
    {state.globals.map((word, i) => {
      const global = trace.guest.manifest.globals[i];
      return <div className="line" key={i}>Global {global.index} · {global.type}<code>{String(word)}</code></div>;
    })}
  </section>;
}

function Reply({ stop, trace, run, show }: { stop: Stop; trace: Trace; run: Run; show: (r: Run) => void }) {
  const { n, call, answer } = stop;
  const [value, set] = useState(answer?.results.join('') ?? '');
  const ask = call.op === 'os.ask';
  const eof = call.op === 'os.read' && !!answer?.data?.length;
  const original = trace.original;
  return <section className="experiment">
    <div className="eyebrow">{run.fork ? 'Fork' : 'Replay'}<span>Local only</span></div>
    {run.fork ? <>
      <p>Forked at request {run.fork}. Only matching replies are reused.</p>
      <div className="line">Original result<b>{result(original)}</b></div>
      <div className="line">Fork result<b>{result(run)}</b></div>
    </> : <>
      {answer && <button className="outline" onClick={() => show(trace.resume(n))}>Replay from #{pad(n)}</button>}
      {answer && (ask || eof) ? <form onSubmit={e => {
        e.preventDefault();
        show(trace.resume(n, ask ? Number(value) : 0));
      }}>
        {ask ? <label>Override reply · i32
          <input type="number" min="-2147483648" max="2147483647" step="1" required value={value} onChange={e => set(e.target.value)}/>
        </label> : <p>Return zero bytes here to simulate an early end of file.</p>}
        <button className="primary" disabled={ask && (value === '' || Number(value) === answer.results[0])}>{ask ? 'Fork & resume' : 'Fork at EOF'}</button>
      </form> : <p>{answer ? 'Select os.ask or a nonempty os.read to change a reply.' : 'Replay stopped before an unrecorded effect.'}</p>}
    </>}
    {run !== original && <button className="outline" onClick={() => show(original)}>Return to recording</button>}
  </section>;
}

function Inspector({ trace }: { trace: Trace }) {
  const [run, setRun] = useState(trace.original);
  const { n } = usePlayer();
  const stop = run.stops[n - 1];
  const view = useMemo(() => stop && trace.inspect(run, n), [trace, run, n, stop]);
  if (!stop || !view) return <main><section>No suspended calls. {result(run)}</section></main>;
  const { state, output, handles } = view;
  const { owner, call, answer } = stop;
  function show(next: Run) {
    seek(next.reason ? next.stops.length : n);
    setRun(next);
  }
  return <>
    <div className="transport">
      <strong>{run.fork ? 'Local fork' : run === trace.original ? 'Recording' : 'Replay'}</strong>
      <Controls run={run}/>
      <div className="result" role="status">{run.reason ? 'Stopped' : 'Result'} <b>{run.reason ? '#' + run.stops.length : result(run)}</b></div>
    </div>
    {run.reason && <div className="notice" role="alert">{run.reason} · No further reply applied.</div>}
    <main>
      <Timeline run={run}/>
      <div className="center">
        <section className="request">
          <div className="eyebrow">Request {pad(n)}<span>{stop.image.length} B · {stop.saved ? 'verified ' + stop.saved : 'reconstructed'}</span></div>
          <h1>{callText(call)}</h1>
          <div className="line">{n === run.fork ? 'Override' : 'Recorded reply'}<code>{answer ? answer.results.join(', ') || 'void' : 'withheld'}</code></div>
          {!!call.data.length && <pre>Sent · {bytesText(call.data)}</pre>}
          {!!answer?.data?.length && <pre>Received · {bytesText(answer.data)}</pre>}
          {answer?.print !== undefined && <pre>Console + {JSON.stringify(answer.print)}</pre>}
          {!answer && trace.original.stops[n - 1]?.answer && <p className="expected">Recording expected <code>{callText(trace.original.stops[n - 1].call)}</code></p>}
        </section>
        <Stack key={n} frames={state.frames}/>
        <Memory trace={trace} state={state}/>
      </div>
      <aside>
        <Reply key={n + ':' + run.fork} stop={stop} trace={trace} show={show} run={run}/>
        <section>
          <div className="eyebrow">Authority<span>Before reply</span></div>
          {owner ? <>
            <div className="line">Node<code>{owner.node}</code></div>
            <div className="line">Worker<code>{owner.worker}</code></div>
            <div className="line">Generation<code>{owner.generation}</code></div>
          </> : <p>No recorded owner for this request.</p>}
          <div className="line">File handles<code>{handles.size}</code></div>
          {[...handles].map(([fd, h]) => <pre key={fd}>{fd} · {h.right} @ {h.at}{'\n'}{h.path}</pre>)}
        </section>
        <section><div className="eyebrow">Console<span>Before reply</span></div>
          <pre className="console">{output || 'No output yet'}</pre>
        </section>
      </aside>
    </main>
  </>;
}

function App() {
  const { process } = usePlayer();
  const recording = records[process];
  const trace = useMemo(() => {
    try { return new Trace(recording); } catch (e) { return e as Error; }
  }, [recording]);
  return <>
    <header>
      <svg width="30" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <path d="M2 21l14 8 14-8M2 15l14 8 14-8M2 9l14 8 14-8-14-8z" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round"/>
      </svg>
      <b>Glass</b><span>Courier debugger</span>
      <small>● &nbsp;Offline</small>
      <label>Process <select value={process} onChange={e => store.dispatch(player.actions.select(Number(e.target.value)))}>
        {records.map(({ start }, i) => <option value={i} key={i}>{start.process} · {start.entry}({start.args.join(', ')})</option>)}
      </select></label>
    </header>
    {trace instanceof Error ? <div className="notice">{trace.message}</div> : <Inspector key={process} trace={trace}/>}
    <footer><span>Program <code title={recording.id}>{recording.id.slice(0, 16)}</code> · WebAssembly</span><span>← → Step &nbsp; · &nbsp; Home / End Jump</span></footer>
  </>;
}

createRoot(document.getElementById('app')!).render(<Provider store={store}><App/></Provider>);
