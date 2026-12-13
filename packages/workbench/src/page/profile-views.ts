import type { View } from './dock.ts';
import { esc, ms } from './ui.ts';
import type { Workbench } from './app.ts';
import { empty, needProject, short } from './view-utils.ts';

export function profileViews(wb: Workbench): Record<string, View> {
  const S = wb.S;
  const V: Record<string, View> = {};

  // ---------- Profile: what a profiled run counted ----------
  let profTab: 'functions' | 'blocks' | 'lines' = 'functions';
  V.profile = {
    title: 'Profile',
    on: ['profile', 'project', 'compile', 'settings', 'run'],
    count: () => (S.profile && S.profile.project === S.project?.id ? S.profile.data.functions.length : ''),
    render(el) {
      if (!needProject(wb, el)) return;
      const p = S.project!;
      const mode = p.spec.compile.profile ?? '';
      const prof = S.profile && S.profile.project === p.id ? S.profile : null;
      const canSnap = !!S.running?.snapshot;
      const head = `<div class="toolbar"><div class="seg sm">${(['functions', 'blocks', 'lines'] as const).map(t => `<button class="${t === profTab ? 'on' : ''}" data-ptab="${t}">${t}</button>`).join('')}</div><button class="btn sm" data-snap ${canSnap ? '' : 'disabled'} title="Read the running program's counters now">Snapshot</button><span class="sp"></span><span class="dim">${prof ? `${esc(prof.what)} · ${new Date(prof.at).toLocaleTimeString()}` : ''}</span></div>`;
      if (!prof) {
        el.innerHTML = `<div class="tabbody col">${head}<div class="scroll"><div class="doc"><p class="empty">${mode ? `This project is compiled with profiling (${esc(mode)}). Run it: its profile shows here when it ends${canSnap ? ', or now with Snapshot' : ' (or with Snapshot while it runs)'}.` : 'No profile yet. Turn on <b>runtime profiling</b> in Settings (calls; blocks for hot loops and lines; time for self and inclusive time), compile, and run.'}</p><p class="note">The compiler adds counters to the program after its optimizer, so the profile describes the optimized code. Each counter is a load, an add and a store; timing reads a clock twice per call and slows small functions much more than large ones.</p></div></div></div>`;
      } else {
        const d = prof.data;
        const timed = d.functions.some(f => f.inclNs !== undefined);
        const totalCalls = d.functions.reduce((n, f) => n + f.calls, 0);
        const totalSelf = timed ? d.functions.reduce((n, f) => n + Math.max(0, f.selfNs ?? 0), 0) : 0;
        const totalWork = d.lines.reduce((n, l) => n + l.work, 0) || 1;
        const pct = (x: number, t: number) => (t ? ((100 * x) / t).toFixed(1) + '%' : '');
        const msOf = (ns?: number) => (ns === undefined ? '' : (ns / 1e6).toFixed(3));
        const traced = new Set(Object.keys(S.summary?.trace.functions ?? {}));
        const fnCell = (f: string) => `<button class="link mono" data-pfn="${esc(f)}" title="${traced.has(f) ? 'its passes and IR' : 'its code in the output (trace it in Settings for its passes)'}">${esc(f)}</button>`;
        const lineCell = (l: string) => {
          const k = l.lastIndexOf(':');
          return `<button class="link mono" data-pline="${esc(l)}">${esc(short(l.slice(0, k).replace(/^.*\//, ''), 28))}:${esc(l.slice(k + 1))}</button>`;
        };
        let table = '';
        if (profTab === 'functions')
          table = `<table class="rt"><tr><th>function</th><th class="num">calls</th>${timed ? '<th class="num">self ms</th><th class="num">self</th><th class="num">incl ms</th>' : '<th class="num">of calls</th>'}<th>source</th></tr>${d.functions
            .slice(0, 300)
            .map(f => `<tr><td>${fnCell(f.name)}</td><td class="num">${f.calls.toLocaleString('en')}</td>${timed ? `<td class="num">${msOf(f.selfNs)}</td><td class="num">${pct(Math.max(0, f.selfNs ?? 0), totalSelf)}</td><td class="num">${msOf(f.inclNs)}</td>` : `<td class="num">${pct(f.calls, totalCalls)}</td>`}<td>${f.loc ? lineCell(f.loc.replace(/:\d+$/, '')) : ''}</td></tr>`)
            .join('')}</table>`;
        else if (profTab === 'blocks')
          table = d.blocks.length
            ? `<table class="rt"><tr><th>function</th><th>block</th><th class="num">count</th><th class="num">values</th><th class="num">work</th><th>lines</th></tr>${d.blocks
                .slice(0, 300)
                .map(b => `<tr><td>${fnCell(b.fn)}</td><td class="mono">${esc(b.block)}</td><td class="num">${b.count.toLocaleString('en')}</td><td class="num">${b.values}</td><td class="num">${pct(b.count * b.values, totalWork)}</td><td>${b.lines.slice(0, 3).map(lineCell).join(' ')}</td></tr>`)
                .join('')}</table>`
            : '<p class="empty padded">No block counts: profile with blocks or time (Settings).</p>';
        else
          table = d.lines.length
            ? `<table class="rt"><tr><th>line</th><th class="num">executions</th><th class="num">work</th><th class="num">of all</th></tr>${d.lines
                .slice(0, 300)
                .map(l => `<tr><td>${lineCell(`${l.file}:${l.line}`)}</td><td class="num">${l.count.toLocaleString('en')}</td><td class="num">${l.work.toLocaleString('en')}</td><td class="num barcell"><span class="bar" style="width:${((100 * l.work) / totalWork).toFixed(1)}%"></span>${pct(l.work, totalWork)}</td></tr>`)
                .join('')}</table>`
            : '<p class="empty padded">No line counts: profile with blocks or time (Settings).</p>';
        el.innerHTML = `<div class="tabbody col">${head}<div class="scroll">${table}<p class="note padded">${d.functions.length} functions called, ${totalCalls.toLocaleString('en')} calls${timed ? `, ${(totalSelf / 1e6).toFixed(1)} ms of self time` : ''}. Work = count × the block's values (instructions in mid), a proxy for time. Inlined code counts in the function it was inlined into, and maps to the callee's lines.</p></div></div>`;
      }
      el.onclick = (e: MouseEvent) => {
        const t = e.target as Element;
        const tab = t.closest<HTMLElement>('[data-ptab]');
        if (tab) {
          profTab = tab.dataset.ptab as typeof profTab;
          wb.emit('profile');
          return;
        }
        if (t.closest('[data-snap]')) return void S.running?.snapshot?.();
        const fn = t.closest<HTMLElement>('[data-pfn]')?.dataset.pfn;
        if (fn) {
          S.fn = fn;
          if (traced(fn)) wb.open('passes');
          else wb.open('output');
          wb.emit('fn', 'step');
          return;
        }
        const line = t.closest<HTMLElement>('[data-pline]')?.dataset.pline;
        if (line) {
          const k = line.lastIndexOf(':');
          const file = line.slice(0, k).replace(/^\//, '');
          S.file = file;
          S.loc = { file, line: +line.slice(k + 1) };
          wb.open('source');
          wb.emit('source', 'loc');
        }
      };
      const traced = (f: string) => !!S.summary?.trace.functions[f];
    },
  };

  return V;
}
