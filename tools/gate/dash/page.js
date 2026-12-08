// page.js — the dashboard page: reads /api/state and /api/events, draws the bar, the host lanes (canvas), the queue,
// the requests and the side sheet. Read-only: it only GETs. Every string of the data goes onto the page as text
// (textContent, never innerHTML).

import * as M from './model.js';

const $ = id => document.getElementById(id);

/** an element: h('div', { class: 'x', data: { id } }, child, 'text', …); strings become text nodes */
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'data') for (const [dk, dv] of Object.entries(v)) e.dataset[dk] = String(dv);
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === 'title' || k === 'role' || k === 'tabindex' || k === 'colspan' || k === 'scope') e.setAttribute(k, String(v));
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
const chip = (text, cls = '') => h('span', { class: `chip ${cls}` }, text);
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));

// ---------------------------------------------------------------- state

const ui = {
  window: localStorage.getItem('gated-dash-window') ?? '1h',
  theme: localStorage.getItem('gated-dash-theme') ?? 'auto',
  store: null,
  /** a slice of the past (the scrubber), or null: the present */
  past: null,
  sel: null,
  detail: null,
  hits: [],
  es: null,
  dirty: true,
  sort: { key: 'id', dir: -1 },
  show: localStorage.getItem('gated-dash-show') ?? 'all',
};
if (!M.WINDOWS[ui.window]) ui.window = '1h';

const wms = () => M.WINDOWS[ui.window];
const mode = () => ui.store?.state.server.mode ?? 'live';
const shown = () => ui.past ?? ui.store;
const tNow = () => M.clockOf(ui.store, Date.now());
const tShown = () => (ui.past ? ui.past.state.at : tNow());

async function getJSON(url) {
  const r = await fetch(url, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

function connect() {
  ui.es?.close();
  const es = new EventSource(`api/events?window=${encodeURIComponent(ui.window)}`);
  ui.es = es;
  const on = kind => es.addEventListener(kind, ev => {
    ui.store = M.applyEvent(ui.store, kind, JSON.parse(ev.data), Date.now());
    if (kind === 'request' && ui.sel?.kind === 'request' && ui.sel.id === JSON.parse(ev.data).id) loadDetail();
    ui.dirty = true;
    setConn(true);
    soon();
  });
  for (const k of ['state', 'job', 'request', 'host', 'tick']) on(k);
  es.onerror = () => setConn(false);
}

function setConn(ok) {
  const c = $('conn');
  c.textContent = ok ? (mode() === 'replay' ? `replay ×${ui.store?.state.rate || 0}` : 'live') : 'reconnecting';
  c.className = `conn${ok ? '' : ' bad'}`;
}

// ---------------------------------------------------------------- the bar

function drawBar(v) {
  const s = shown().state;
  $('where').textContent = `${s.server.name}${s.server.config ? ` · config ${s.server.config.slice(0, 8)}` : ''}`;
  const pill = (n, label, bad = false) => h('span', { class: `pill${bad ? ' bad' : ''}` }, h('b', {}, String(n)), h('span', {}, label));
  fill($('pills'), pill(v.bar.running, 'running'), pill(v.bar.queued, 'queued'), pill(v.bar.requests, v.bar.requests === 1 ? 'request' : 'requests'), pill(ui.past ? '—' : v.bar.itemsPerMinute, 'items/min'), v.bar.failing ? pill(v.bar.failing, 'failing', true) : null);
  const callouts = [];
  for (const host of v.hosts) {
    if (host.state === 'lost') callouts.push(h('div', { class: 'callout bad' }, h('b', {}, `${host.name} is lost`), ` — its jobs run elsewhere or wait for it (${host.why ?? 'its executor did not come back'})`));
    else if (host.executor === 'not connected') callouts.push(h('div', { class: 'callout caveat' }, h('b', {}, `${host.name}: its executor is not connected`), ' — it takes no new jobs; it is called lost after 45 s'));
  }
  if (ui.past) callouts.push(h('div', { class: 'callout caveat' }, h('b', {}, `The history at ${M.clock(ui.past.state.at, mode(), true)}`), ' — from what the server keeps: a job waiting then shows the last reason recorded for it; a running job\'s progress is estimated from its times. ', h('button', { class: 'btn sm', on: { click: goLive } }, 'back to live')));
  fill($('callouts'), callouts);
}

// ---------------------------------------------------------------- the lanes

const RH = 14;
const GUTTER = 70;
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const FONT = 'Arial, "Liberation Sans", "Helvetica Neue", Helvetica, sans-serif';

function drawLanes(v) {
  const cv = $('lanes');
  const C = { paper: css('--sheet'), ink: css('--ink'), mut: css('--ink-2'), hair: css('--hair'), rule: css('--rule'), fill: css('--fill'), fill2: css('--fill-2'), acc: css('--accent'), sel: css('--sel'), bg: css('--bg'), good: css('--st-good'), warn: css('--st-warn'), tintRun: Number(css('--tint-run')) || 0.3, tintEnd: Number(css('--tint-end')) || 0.15 };
  C.ev = { test: css('--ev-test'), checkpoint: css('--ev-checkpoint'), pr: css('--ev-pr') };
  C.rq = Array.from({ length: M.REQUESTER_SLOTS + 1 }, (_, i) => css(`--rq-${i}`));
  const order = shown().state.requesters;
  const w = cv.parentElement.clientWidth - 32;
  const blocks = v.hosts.map(host => ({ host, placed: M.placeLanes(v.jobs, host, v.t), band: host.shared ? 22 : 0 }));
  const height = 8 + blocks.reduce((n, b) => n + 22 + b.host.cores * RH + b.band + 10, 0) + 22;
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(height * dpr);
  cv.style.height = `${height}px`;
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, w, height);
  const x0 = GUTTER;
  const gw = w - GUTTER - 12;
  const X = t => x0 + ((t - v.from) / (v.t - v.from)) * gw;
  const label = (s, x, y, o = {}) => {
    ctx.font = `${o.bold ? 'bold ' : ''}${o.size ?? 11}px ${FONT}`;
    ctx.fillStyle = o.color ?? C.ink;
    ctx.textAlign = o.align ?? 'left';
    ctx.textBaseline = o.base ?? 'alphabetic';
    ctx.fillText(String(s), x, y);
  };
  const cut = (s, max, size = 10) => {
    ctx.font = `${size}px ${FONT}`;
    if (ctx.measureText(s).width <= max) return s;
    let t = s;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
    return t.length > 1 ? `${t}…` : '';
  };
  ui.hits = [];
  let y = 8;
  // the time grid
  const tk = M.ticks(v.from, v.t, Math.max(3, Math.floor(gw / 110)));
  for (const t of tk) {
    if (t < shown().state.since) continue;
    ctx.fillStyle = C.rule;
    ctx.fillRect(Math.round(X(t)), 4, 1, height - 26);
    label(M.clock(t, mode()), X(t), height - 8, { size: 10, color: C.mut, align: 'center' });
  }
  for (const b of blocks) {
    const hst = b.host;
    const head = `${hst.name}  ${hst.arch} · ${hst.capacity} of ${hst.cores} cores${hst.load ? ` · load ${hst.load[0].toFixed(1)}/${hst.nproc}` : ''}${hst.state === 'lost' ? ' · LOST' : hst.executor === 'not connected' ? ' · executor not connected' : ''}`;
    label(head, 6, y + 13, { size: 11, bold: true, color: hst.state === 'lost' ? C.acc : C.ink });
    if (hst.why) label(cut(hst.why, gw * 0.45, 10), w - 12, y + 13, { size: 10, color: C.mut, align: 'right' });
    y += 22;
    const top = y;
    ctx.fillStyle = C.fill;
    ctx.fillRect(x0, top, gw, hst.cores * RH);
    // cores beyond the capacity it may use now: hatched by a rule
    for (let c = 0; c < hst.cores; c++) {
      const cpus = hst.cpus?.[c];
      label(cpus ? `${c} · ${cpus}` : String(c), x0 - 6, top + c * RH + RH / 2 + 0.5, { size: 9.5, color: c >= hst.capacity ? C.acc : C.mut, align: 'right', base: 'middle' });
    }
    for (const { job: j, rows } of b.placed) {
      const xs = Math.max(x0, X(j.startedAt));
      const xe = Math.min(x0 + gw, X(j.endedAt ?? v.t));
      if (xe < x0 || xs > x0 + gw) continue;
      const wid = Math.max(1.5, xe - xs);
      const st = M.jobStatus(j);
      const ev = M.eventClass(j.event);
      const running = j.state === 'running' || j.state === 'stopping';
      const selected = ui.sel?.kind === 'job' && ui.sel.id === j.id;
      const rq = C.rq[M.requesterSlot(order, j.requesters[0])];
      for (const r of rows) {
        const ry = top + r * RH;
        // the event's tint over paper: solid while it runs, lighter once it ended; background work grey and hatched,
        // a timed run ink
        ctx.fillStyle = C.paper;
        ctx.fillRect(xs, ry + 0.5, wid, RH - 1);
        if (ev === 'timing') {
          ctx.fillStyle = C.ink;
          ctx.globalAlpha = running ? 1 : 0.55;
          ctx.fillRect(xs, ry + 0.5, wid, RH - 1);
        } else if (ev === 'bg') {
          ctx.fillStyle = C.fill2;
          ctx.globalAlpha = running ? 1 : 0.6;
          ctx.fillRect(xs, ry + 0.5, wid, RH - 1);
          ctx.globalAlpha = running ? 0.5 : 0.3;
          hatch(ctx, xs, ry + 0.5, wid, RH - 1, C.mut);
        } else {
          ctx.fillStyle = C.ev[ev];
          ctx.globalAlpha = running ? C.tintRun : C.tintEnd;
          ctx.fillRect(xs, ry + 0.5, wid, RH - 1);
        }
        ctx.globalAlpha = 1;
        // the requester's hue as the left edge
        if (wid > 4) {
          ctx.fillStyle = rq;
          ctx.fillRect(xs, ry + 0.5, 2.5, RH - 1);
        }
        ctx.strokeStyle = C.paper;
        ctx.lineWidth = 0.5;
        ctx.strokeRect(xs + 0.25, ry + 0.75, wid - 0.5, RH - 1.5);
        ui.hits.push({ x: xs, y: ry, w: wid, h: RH, kind: 'job', id: j.id });
      }
      // one outline round its rows: red when an item failed, amber dashed when preempted, grey dashed when cancelled,
      // red when selected
      const rmin = Math.min(...rows);
      const rmax = Math.max(...rows);
      const contiguous = rmax - rmin + 1 === rows.length;
      const outline = (stroke, lw, dash) => {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw;
        ctx.setLineDash(dash ?? []);
        if (contiguous) ctx.strokeRect(xs + lw / 2, top + rmin * RH + lw / 2, wid - lw, (rmax - rmin + 1) * RH - lw);
        else for (const r of rows) ctx.strokeRect(xs + lw / 2, top + r * RH + lw / 2, wid - lw, RH - lw);
        ctx.setLineDash([]);
      };
      if (st.key === 'preempted') outline(C.warn, 1.2, [4, 3]);
      if (st.key === 'cancelled') outline(C.mut, 1, [2, 2]);
      if (st.key === 'fail') outline(C.acc, 1.5);
      if (selected) outline(C.acc, 2);
      // the label on its first row; its end mark: a check (green; grey with known failures), a red cross
      const mark = st.key === 'pass' || st.key === 'known' || st.key === 'fail';
      const lab = `${j.timed ? 'T ' : ''}${M.jobName(j)}${j.items > 1 ? ` ${j.done}/${j.items}` : ''}`;
      const room = wid - 8 - (mark ? 12 : 0);
      if (room > 24) label(cut(lab, room), xs + 5, top + rmin * RH + RH / 2 + 0.5, { size: 10, color: ev === 'timing' ? C.bg : C.ink, base: 'middle' });
      if (mark && wid > 14) {
        const cx = xe - 7;
        const cy = top + rmin * RH + RH / 2;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        if (st.key === 'fail') {
          ctx.strokeStyle = C.acc;
          ctx.moveTo(cx - 3, cy - 3); ctx.lineTo(cx + 3, cy + 3); ctx.moveTo(cx - 3, cy + 3); ctx.lineTo(cx + 3, cy - 3);
        } else {
          ctx.strokeStyle = ev === 'timing' ? C.bg : st.key === 'pass' ? C.good : C.mut;
          ctx.moveTo(cx - 3.5, cy); ctx.lineTo(cx - 1, cy + 2.5); ctx.lineTo(cx + 3.5, cy - 3);
        }
        ctx.stroke();
      }
      if (running && j.items > 1) {
        ctx.fillStyle = ev === 'timing' ? C.bg : C.ink;
        ctx.fillRect(xs, top + rmax * RH + RH - 2.5, wid * Math.min(1, j.done / j.items), 1.5);
      }
    }
    // a timed run's quiet band: the cores the host keeps to beside it
    for (const { job: j } of b.placed.filter(p => p.job.timed)) {
      const xs = Math.max(x0, X(j.startedAt));
      const xe = Math.min(x0 + gw, X(j.endedAt ?? v.t));
      if (xe <= xs) continue;
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(xs + 0.5, top + 0.5, xe - xs - 1, hst.cores * RH - 1);
      ctx.setLineDash([]);
      label(`timed: ≤ ${hst.quietCores ?? hst.cores} cores beside it`, xs + 4, top - 4, { size: 9.5, color: C.mut });
    }
    y += hst.cores * RH;
    // a shared host: the cores other work used, as a grey band under its lanes
    if (b.band) {
      const by = y + 4;
      const bh = b.band - 6;
      ctx.fillStyle = C.fill;
      ctx.fillRect(x0, by, gw, bh);
      const s = (hst.others ?? []).filter(o => o.at <= v.t);
      ctx.fillStyle = C.mut;
      ctx.globalAlpha = 0.45;
      for (let i = 0; i < s.length; i++) {
        const xa = Math.max(x0, X(s[i].at));
        const xb = Math.min(x0 + gw, X(s[i + 1]?.at ?? v.t));
        if (xb <= xa) continue;
        const f = Math.min(1, s[i].cores / Math.max(1, hst.cores));
        ctx.fillRect(xa, by + bh * (1 - f), xb - xa, bh * f);
      }
      ctx.globalAlpha = 1;
      label('other work', x0 - 6, by + bh / 2 + 0.5, { size: 9.5, color: C.mut, align: 'right', base: 'middle' });
      const last = s[s.length - 1];
      if (last) label(`${last.cores} cores`, x0 + gw - 4, by + bh / 2 + 0.5, { size: 9.5, color: C.mut, align: 'right', base: 'middle' });
      y += b.band;
    }
    y += 10;
  }
  // now
  if (!ui.past) {
    ctx.fillStyle = C.ink;
    ctx.fillRect(Math.round(x0 + gw) - 1, 4, 1.5, height - 26);
  }
  $('legend').textContent = `${ui.window} to ${M.clock(v.t, mode(), true)}`;
  drawLaneTable(v);
}

function drawLaneTable(v) {
  const rows = v.running.map(j => h('tr', {}, h('td', {}, j.host ?? ''), h('td', { class: 'mono' }, (j.cores ?? []).join(',') || `${j.width}`), h('td', { class: 'mono' }, j.id), h('td', {}, M.jobName(j)), h('td', { class: 'num' }, `${j.done}/${j.items}`), h('td', {}, j.requesters.join(', '))));
  fill($('lanetable'), h('tr', {}, ...['host', 'cores', 'job', 'what', 'items', 'for'].map(x => h('th', { scope: 'col' }, x))), rows.length ? rows : h('tr', {}, h('td', { colspan: 6, class: 'mut' }, 'nothing runs')));
}

function hitAt(ev) {
  const r = $('lanes').getBoundingClientRect();
  const x = ev.clientX - r.left;
  const y = ev.clientY - r.top;
  return ui.hits.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
}

/** diagonal hatching (background work), clipped to the rectangle */
function hatch(ctx, x, y, w, hgt, color) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, hgt);
  ctx.clip();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let k = x - hgt; k < x + w; k += 5) {
    ctx.moveTo(k, y + hgt);
    ctx.lineTo(k + hgt, y);
  }
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- queue, requests, notes

/** a state marker: its shape says the state, its title the word */
const marker = st => h('span', { class: `st st-${st.key}`, title: st.word, role: 'img' }, h('span', { class: 'sr' }, st.word));
/** an event chip: its hue on the left edge, the word in ink */
const evChip = e => h('span', { class: `chip ev ev-${M.eventClass(e)}`, title: `event ${e}: ${M.EVENT_LABEL[M.eventClass(e)]}` }, e ?? '?');
/** a requester: the name after its hue stripe */
function who(name) {
  const el = h('span', { class: 'who', title: `requester ${name}` }, name);
  el.style.setProperty('--rq', `var(--rq-${M.requesterSlot(shown().state.requesters, name)})`);
  return el;
}
const num = (n, cls = '') => h('td', { class: `num ${n === 0 ? 'zero' : ''} ${cls}` }, String(n));

function drawQueue(v) {
  $('qcount').textContent = v.queue.length ? `${v.queue.length} waiting` : '';
  const t = tShown();
  const head = h('thead', {}, h('tr', {}, ...['', 'job', 'what (edge: event)', 'why', 'items', 'waited'].map((x, i) => h('th', { scope: 'col', class: i >= 4 ? 'num' : '' }, x))));
  if (!v.queue.length) return fill($('queue'), head, h('tbody', {}, h('tr', { class: 'muted' }, h('td', { colspan: 6 }, 'nothing waits'))));
  fill(
    $('queue'),
    head,
    h(
      'tbody',
      {},
      v.queue.slice(0, 400).map(j => {
        const st = M.jobStatus(j);
        const tr = h(
          'tr',
          { class: `muted ${ui.sel?.kind === 'job' && ui.sel.id === j.id ? 'sel' : ''}`, title: `${j.id} ${M.jobName(j)}, ${j.event ?? '?'}, ${j.width} cores, for ${j.requesters.join(', ')}: ${j.blocked ?? st.word}`, on: { click: () => select('job', j.id) } },
          h('td', {}, marker(st)),
          h('td', { class: 'mono' }, j.id),
          h('td', { class: `name ev-${M.eventClass(j.event)}` }, M.jobName(j)),
          h('td', {}, h('span', { class: 'chips' }, ...M.reasons(j).slice(0, 2).map(c => chip(c.text, c.acc ? 'acc' : '')))),
          num(j.items),
          h('td', { class: 'num' }, M.duration(t - j.queuedAt)),
        );
        return tr;
      }),
    ),
  );
}

function ledgerEl(l, cls = '') {
  const cell = (dt, dd, bad = false) => h('div', { class: bad ? 'bad' : '' }, h('dt', {}, dt), h('dd', {}, String(dd)));
  return h('dl', { class: `ledger ${cls}` }, cell('passed', l.passed), cell('known failures', l.known), cell('failed', l.failed, l.failed > 0), cell('pending', l.pending));
}

function drawRequests(v) {
  const t = tShown();
  const rows = M.requestRows(v.requests, ui.sort, ui.show);
  $('rcount').textContent = `${v.requests.filter(r => r.state === 'active').length} open · ${v.requests.length} in the window${rows.length !== v.requests.length ? ` · ${rows.length} shown` : ''}`;
  const sortable = { id: 'id', took: 'took', failed: 'failed' };
  const cols = [['', ''], ['id', 'id'], ['event', ''], ['task', ''], ['requester', ''], ['tree', ''], ['submitted', 'num'], ['took', 'num'], ['items', ''], ['passed', 'num'], ['known', 'num'], ['failed', 'num'], ['pending', 'num'], ['proven', 'num'], ['verdict', '']];
  const head = h(
    'thead',
    {},
    h(
      'tr',
      {},
      ...cols.map(([name, cls]) => {
        const key = sortable[name];
        const th = h('th', { scope: 'col', class: `${cls} ${key ? 'sort' : ''} ${ui.sort.key === key ? 'sorted' : ''}`, title: key ? `sort by ${name}` : name === 'known' ? 'known failures: in suites that allow them, judged by count' : name === 'proven' ? 'items whose evidence was reused' : null }, name, key && ui.sort.key === key ? (ui.sort.dir < 0 ? ' ↓' : ' ↑') : '');
        if (key) th.addEventListener('click', () => {
          ui.sort = { key, dir: ui.sort.key === key ? -ui.sort.dir : -1 };
          ui.dirty = true;
          render();
        });
        return th;
      }),
    ),
  );
  if (!rows.length) return fill($('requests'), head, h('tbody', {}, h('tr', { class: 'muted' }, h('td', { colspan: cols.length }, ui.show === 'all' ? 'no requests in this window' : `no ${ui.show} requests in this window`))));
  fill(
    $('requests'),
    head,
    h(
      'tbody',
      {},
      rows.slice(0, 300).map(r => {
        const st = M.requestStatus(r);
        const p = M.progress(r);
        const word = M.verdictWord(r);
        const cls = [st.open ? (st.key === 'waiting' ? 'muted' : '') : st.key === 'fail' ? 'failrow' : 'closed', st.key === 'cancelled' ? 'struck' : '', ui.sel?.kind === 'request' && ui.sel.id === r.id ? 'sel' : ''].join(' ');
        const mini = h('span', { class: 'mini', title: `${p.done} of ${p.total} items have an outcome` }, meterBar(p.share, r.ledger.failed > 0));
        return h(
          'tr',
          { class: cls, title: `${r.id}: ${st.word}`, on: { click: () => select('request', r.id) } },
          h('td', {}, marker(st)),
          h('td', { class: 'mono' }, r.id),
          h('td', {}, evChip(r.event)),
          h('td', { class: 'name', title: r.task }, r.task),
          h('td', {}, who(r.requester)),
          h('td', { class: 'mono' }, r.tree.slice(0, 8)),
          h('td', { class: 'num', title: M.clock(r.submittedAt, mode(), true) }, M.ago(r.submittedAt, t)),
          h('td', { class: 'num', title: r.finishedAt !== null ? 'took' : 'so far' }, r.finishedAt !== null ? M.duration(r.finishedAt - r.submittedAt) : `${M.duration(t - r.submittedAt)}…`),
          h('td', {}, mini),
          num(r.ledger.passed),
          num(r.ledger.known),
          num(r.ledger.failed, r.ledger.failed ? 'bad' : ''),
          num(r.ledger.pending),
          num(r.items.cached),
          h('td', { class: `verdict ${word === 'FAIL' ? 'fail' : ''}` }, st.open ? '' : word),
        );
      }),
    ),
  );
}

function meterBar(share, bad) {
  const i = h('i', { class: bad ? 'bad' : '' });
  i.style.width = `${Math.round(share * 1000) / 10}%`;
  return i;
}

/** the legend under the bar: events, requesters, states */
function drawLegend() {
  const order = shown().state.requesters ?? [];
  const sw = cls => h('span', { class: `sw ${cls}` });
  const states = [['waiting', 'waiting'], ['running', 'running'], ['requeued', 'preempted / requeued'], ['pass', 'passed'], ['known', 'passed, known failures'], ['fail', 'failed'], ['cancelled', 'cancelled / lost']];
  fill(
    $('legendbar'),
    h('span', { class: 'grp' }, h('b', {}, 'event'), ...['test', 'checkpoint', 'pr', 'bg', 'timing'].map(e => h('span', { class: 'it' }, sw(`ev-${e}`), M.EVENT_LABEL[e]))),
    h('span', { class: 'grp' }, h('b', {}, 'state'), ...states.map(([k, word]) => h('span', { class: 'it' }, marker({ key: k, word }), word))),
    order.length ? h('span', { class: 'grp' }, h('b', {}, 'requester (left edge)'), ...order.slice(0, M.REQUESTER_SLOTS).map(w => who(w)), order.length > M.REQUESTER_SLOTS ? h('span', { class: 'it' }, who('others')) : null) : null,
  );
}

function drawNotes() {
  const notes = (shown().state.notes ?? []).slice(-14).reverse();
  if (!notes.length) return fill($('notes'), h('li', { class: 'mut' }, 'nothing yet'));
  fill($('notes'), notes.map(n => h('li', {}, h('span', { class: 'mono mut' }, M.clock(n.at, mode(), true)), h('span', { class: 'mut' }, n.kind), h('span', {}, n.text))));
}

// ---------------------------------------------------------------- the side sheet

function select(kind, id) {
  ui.sel = ui.sel?.kind === kind && ui.sel.id === id ? null : { kind, id };
  ui.detail = null;
  if (ui.sel?.kind === 'request') loadDetail();
  ui.dirty = true;
  render();
}

async function loadDetail() {
  const sel = ui.sel;
  if (sel?.kind !== 'request') return;
  try {
    const d = await getJSON(`api/requests/${encodeURIComponent(sel.id)}${ui.past ? `?at=${ui.past.state.at}` : ''}`);
    if (ui.sel === sel) {
      ui.detail = d;
      drawSheet();
    }
  } catch (e) {
    if (ui.sel === sel) ui.detail = { error: String(e.message ?? e) };
    drawSheet();
  }
}

function sheetHead(title, about, ...chips) {
  return h('div', { class: 'bhead' }, h('div', { class: 'row' }, h('b', { class: 'mono' }, title), ...chips, h('span', { class: 'grow' }), h('button', { class: 'btn sm', on: { click: () => select(ui.sel.kind, ui.sel.id) } }, 'close')), h('p', { class: 'about' }, about));
}

function kv(pairs) {
  return h('dl', { class: 'kv' }, pairs.filter(p => p && p[1] !== undefined && p[1] !== null && p[1] !== '').flatMap(([k, val]) => [h('dt', {}, k), h('dd', {}, val)]));
}

function drawSheet() {
  const sh = $('sheet');
  if (!ui.sel) {
    sh.hidden = true;
    return;
  }
  sh.hidden = false;
  if (ui.sel.kind === 'job') return fill(sh, jobSheet(shown().jobs.get(ui.sel.id)));
  return fill(sh, requestSheet());
}

function jobSheet(j) {
  if (!j) return [sheetHead(ui.sel.id, 'not in this window any more')];
  const host = j.host ? shown().hosts.get(j.host) : null;
  const cpus = j.cores && host?.cpus ? j.cores.map(c => host.cpus[c]).join(' ') : '';
  const t = tShown();
  const stateLine = j.state === 'queued' ? `waiting ${M.duration(t - j.queuedAt)}` : j.state === 'running' || j.state === 'stopping' ? `${j.state} ${M.duration(t - j.startedAt)}${j.stopReason ? ` (${j.stopReason})` : ''}` : `${j.outcome ?? j.state}${j.stopReason ? `: ${j.stopReason}` : ''}`;
  return [
    sheetHead(j.id, `${M.jobName(j)} · ${M.jobStatus(j).word}`, marker(M.jobStatus(j)), evChip(j.event), j.requesters[0] ? who(j.requesters[0]) : null, j.timed ? chip('timed') : null, j.preemptible ? chip('preemptible') : null, j.memoryHeavy ? chip('memory-heavy') : null),
    h(
      'div',
      { class: 'params' },
      kv([
        ['family', j.family],
        ['variant', j.variant || '—'],
        ['suite', j.suite],
        ['architecture', j.arch],
        ['state', stateLine],
        ['host', j.host],
        ['cores', j.cores ? `${j.cores.join(', ')} (${j.width} wide)` : `${j.width}`],
        ['CPUs', cpus],
        ['items', `${j.done} of ${j.items} have a line${j.estimated ? ' (estimated from its times)' : ''}${j.failed ? `, ${j.failed} did not pass` : ''}${j.known ? `, ${j.known} known failures` : ''}`],
        ['event', j.event],
        ['queued', M.clock(j.queuedAt, mode(), true)],
        ['started', j.startedAt !== undefined ? `${M.clock(j.startedAt, mode(), true)} (waited ${M.duration(j.startedAt - j.queuedAt)})` : null],
        ['ended', j.endedAt !== undefined ? `${M.clock(j.endedAt, mode(), true)}${j.startedAt !== undefined ? ` (ran ${M.duration(j.endedAt - j.startedAt)})` : ''}` : null],
        ['attempt', j.attempt > 1 ? String(j.attempt) : null],
        ['preempted', j.preemptions ? `${j.preemptions} times` : null],
        ['made for', j.createdFor],
        ['requests', j.requests.join(', ')],
        ['for', j.requesters.join(', ')],
      ]),
      j.state === 'queued' ? [h('h3', {}, 'why it waits'), h('div', { class: 'chips' }, ...M.reasons(j).map(c => chip(c.text, c.acc ? 'acc' : ''))), h('p', {}, j.blocked ?? (j.rank !== undefined ? 'its turn has not come (rank and fair queueing)' : 'it waits for the jobs it comes after'))] : null,
    ),
  ];
}

function requestSheet() {
  const r = shown().requests.get(ui.sel.id);
  const d = ui.detail;
  if (!r && !d?.request) return [sheetHead(ui.sel.id, 'not in this window any more')];
  const rq = d?.request ?? r;
  const word = M.verdictWord(rq);
  const out = [
    sheetHead(rq.id, `${rq.event} ${rq.task} for ${rq.requester} · tree ${rq.tree} · ${M.requestStatus(rq).word}`, marker(M.requestStatus(rq)), evChip(rq.event), who(rq.requester), chip(word, word === 'FAIL' ? 'acc' : 'ink')),
    h(
      'div',
      { class: 'params' },
      ledgerEl(rq.ledger),
      kv([
        ['submitted', M.clock(rq.submittedAt, mode(), true)],
        ['first job', rq.firstStartAt !== null ? `${M.clock(rq.firstStartAt, mode(), true)} (waited ${M.duration(rq.firstStartAt - rq.submittedAt)})` : null],
        ['finished', rq.finishedAt !== null ? `${M.clock(rq.finishedAt, mode(), true)} (took ${M.duration(rq.finishedAt - rq.submittedAt)})` : null],
        ['items', `${rq.items.total}: ${rq.items.run} run, ${rq.items.shared} shared, ${rq.items.cached} already proven, ${rq.ledger.deferred} deferred`],
        ['saved', rq.savedMs ? `${M.duration(rq.savedMs)} of jobs` : null],
        ['verdict', rq.state === 'active' ? null : `${word}${rq.judged && rq.verdict !== rq.judged ? ` by its suites (the scheduler's item verdict: ${rq.verdict})` : ''}`],
        ['audit', rq.audit ? `${rq.audit.checked} items re-run, ${rq.audit.disagreed} disagreed` : null],
      ]),
    ),
  ];
  const p = out[1];
  if (!d) {
    p.append(h('p', { class: 'mut' }, 'loading…'));
    return out;
  }
  if (d.error) {
    p.append(h('p', { class: 'acc' }, d.error));
    return out;
  }
  p.append(h('h3', {}, `demands (${d.demands.length})`));
  p.append(
    h(
      'table',
      {},
      h('tr', {}, ...['suite', 'arch', 'strength', 'items', 'verdict'].map(x => h('th', { scope: 'col' }, x))),
      d.demands.map(dm =>
        h(
          'tr',
          {},
          h('td', {}, dm.suite ?? `${dm.family}${dm.variant ? ` ${dm.variant}` : ''}`, dm.failuresAllowed ? [' ', h('span', { class: 'chip', title: dm.failuresAllowed }, 'failures allowed')] : null, dm.messages.length ? h('div', { class: 'acc' }, dm.messages.slice(0, 3).join('; ')) : null),
          h('td', {}, dm.arch),
          h('td', {}, chip(dm.strength, dm.strength === 'required' ? 'ink' : '')),
          h('td', { class: 'num' }, `${dm.counts.total - dm.counts.pending - dm.counts.deferred}/${dm.counts.total}${dm.counts.failed ? ` · ${dm.counts.failed} failed` : ''}${dm.counts.known ? ` · ${dm.counts.known} known` : ''}`),
          h('td', { class: dm.verdict === 'fail' ? 'acc' : '' }, dm.verdict ?? '…'),
        ),
      ),
    ),
  );
  p.append(h('h3', {}, 'explain'), h('ul', { class: 'lines mono' }, (d.explain.length ? d.explain : ['nothing to wait for']).map(l => h('li', {}, l))));
  if (d.failed.length) {
    p.append(h('h3', {}, `did not pass (${d.failed.length + d.more.failed})`), h('ul', { class: 'lines' }, d.failed.map(l => h('li', {}, h('span', { class: 'acc' }, l.outcome), ' ', h('span', { class: 'mono' }, l.item), ` · ${l.family}${l.variant ? ` ${l.variant}` : ''} @${l.arch}${l.job ? ` · ${l.job}` : ''}${l.note ? ` · ${l.note}` : ''}`))));
    if (d.more.failed) p.append(h('p', { class: 'mut' }, `… and ${d.more.failed} more (npm run gate -- ledger ${rq.id})`));
  }
  if (d.pending.length) {
    p.append(h('h3', {}, `pending (${d.pending.length + d.more.pending})`), h('ul', { class: 'lines' }, d.pending.slice(0, 40).map(l => h('li', {}, h('span', { class: 'mono' }, l.item), ` · ${l.family}${l.variant ? ` ${l.variant}` : ''} @${l.arch}${l.job ? ` · ${l.job}` : ''}`))));
    if (d.pending.length > 40 || d.more.pending) p.append(h('p', { class: 'mut' }, `… and ${d.pending.length - 40 + d.more.pending} more`));
  }
  p.append(h('h3', {}, 'configuration'));
  if (d.config) p.append(h('p', { class: 'mono' }, d.config.hash), h('ul', { class: 'lines' }, d.config.files.map(f => h('li', {}, h('span', {}, f.name), ' ', f.local ? chip('.local', 'acc') : null, ' ', h('span', { class: 'mono mut' }, f.sha256.slice(0, 12))))));
  else p.append(h('p', { class: 'mut' }, 'the request carries no configuration stamp'));
  return out;
}

// ---------------------------------------------------------------- the scrubber

function drawScrub() {
  if (!ui.store) return;
  const s = ui.store.state;
  const now = tNow();
  const since = Math.min(s.since, now);
  const at = tShown();
  const range = $('scrub');
  range.min = String(since);
  range.max = String(Math.max(now, since + 1));
  range.step = String(Math.max(1000, Math.round((now - since) / 2000)));
  if (document.activeElement !== range || !ui.past) range.value = String(at);
  range.style.setProperty('--pct', `${(((at - since) / Math.max(1, now - since)) * 100).toFixed(2)}%`);
  $('tlk').textContent = `${ui.past ? 'history ' : ''}${M.clock(at, mode(), true)}`;
  $('live').classList.toggle('on', !ui.past);
}

let scrubTimer = null;
function onScrub() {
  const range = $('scrub');
  const at = Number(range.value);
  if (at >= Number(range.max) - Number(range.step)) return goLive();
  clearTimeout(scrubTimer);
  scrubTimer = setTimeout(async () => {
    const s = await getJSON(`api/state?window=${ui.window}&at=${Math.round(at)}`);
    ui.past = M.fromState(s, Date.now());
    if (ui.sel?.kind === 'request') loadDetail();
    ui.dirty = true;
    render();
  }, 120);
}

function goLive() {
  ui.past = null;
  ui.dirty = true;
  if (ui.sel?.kind === 'request') loadDetail();
  render();
}

// ---------------------------------------------------------------- render

function render() {
  if (!ui.store) return;
  const st = shown();
  const v = M.view(st, tShown(), wms());
  drawLanes(v);
  if (ui.dirty) {
    drawBar(v);
    drawQueue(v);
    drawRequests(v);
    drawLegend();
    drawNotes();
    drawSheet();
    ui.dirty = false;
  }
  drawScrub();
}

/** a render at the next frame (events come in bursts) */
let frame = 0;
function soon() {
  if (!frame) frame = requestAnimationFrame(() => {
    frame = 0;
    render();
  });
}

function setTheme(t) {
  ui.theme = t;
  localStorage.setItem('gated-dash-theme', t);
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  for (const b of $('theme').children) b.classList.toggle('on', b.dataset.t === t);
  render();
}

async function setWindow(w) {
  ui.window = w;
  localStorage.setItem('gated-dash-window', w);
  for (const b of $('window').children) b.classList.toggle('on', b.dataset.w === w);
  if (ui.past) ui.past = M.fromState(await getJSON(`api/state?window=${w}&at=${ui.past.state.at}`), Date.now());
  connect();
  ui.dirty = true;
  render();
}

for (const b of $('window').children) b.addEventListener('click', () => setWindow(b.dataset.w));
for (const b of $('theme').children) b.addEventListener('click', () => setTheme(b.dataset.t));
for (const b of $('rshow').children) {
  b.classList.toggle('on', b.dataset.s === ui.show);
  b.addEventListener('click', () => {
    ui.show = b.dataset.s;
    localStorage.setItem('gated-dash-show', ui.show);
    for (const x of $('rshow').children) x.classList.toggle('on', x === b);
    ui.dirty = true;
    render();
  });
}
$('scrub').addEventListener('input', onScrub);
$('live').addEventListener('click', goLive);
$('lanes').addEventListener('click', ev => {
  const hit = hitAt(ev);
  if (hit) select(hit.kind, hit.id);
});
$('lanes').addEventListener('mousemove', ev => {
  const hit = hitAt(ev);
  const j = hit ? shown().jobs.get(hit.id) : null;
  $('lanes').style.cursor = j ? 'pointer' : 'crosshair';
  $('hover').textContent = j ? `${j.id} · ${M.jobName(j)} · ${M.jobStatus(j).word} · ${j.event ?? '?'} · ${j.host} cores ${(j.cores ?? []).join(',') || j.width} · ${j.done}/${j.items} items${j.failed ? ` · ${j.failed} failed` : ''}${j.known ? ` · ${j.known} known` : ''} · for ${j.requesters.join(', ')}` : '';
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && ui.sel) select(ui.sel.kind, ui.sel.id);
});
window.addEventListener('resize', () => render());

setTheme(ui.theme);
for (const b of $('window').children) b.classList.toggle('on', b.dataset.w === ui.window);
connect();
// the lanes move with the clock: once a second (a replay, four times)
setInterval(() => render(), 1000);
setInterval(() => {
  if (mode() === 'replay' && !ui.past) render();
}, 250);
setInterval(() => {
  if (ui.sel?.kind === 'request' && !ui.past) loadDetail();
}, 5000);
