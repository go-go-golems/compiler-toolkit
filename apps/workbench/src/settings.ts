import { emptySpec } from '@go-go-golems/ctk-workbench';
import type { ProjectSpec } from '@go-go-golems/ctk-workbench';
import { esc, guarded, toast } from '@go-go-golems/ctk-workbench/page';
import type { View, Workbench } from '@go-go-golems/ctk-workbench/page';

export function blankCProject(id: string): ProjectSpec {
  const p = emptySpec(id);
  Object.assign(p.compile, { target: 'wasm', include: [], defines: {}, optimize: true });
  p.run.kind = 'wasi';
  return p;
}

export function settings(wb: Workbench): View {
  const S = wb.S;
  // ---------- Settings: the project's compile and run configuration ----------
  return {
    title: 'Settings',
    on: ['project', 'settings'],
    render(el) {
      if (!S.project) return;
      const p = S.project!;
      const c = p.spec.compile;
      const r = p.spec.run;
      const kv = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => (v === '' ? k : `${k}=${v}`)).join('\n');
      el.innerHTML = `<div class="tabbody col"><div class="scroll"><div class="block saveform settings">
        <header><h2>Compile</h2><span class="sub">kept with the project in this browser</span></header>
        <label>translation units, one a line<textarea name="sources" rows="${Math.min(8, c.sources.length + 1)}">${esc(c.sources.join('\n'))}</textarea></label>
        <label>include directories (-I), one a line<textarea name="include" rows="2">${esc((c.include ?? []).join('\n'))}</textarea></label>
        <label>macros (-D NAME=VALUE), one a line<textarea name="defines" rows="${Math.min(8, Object.keys(c.defines ?? {}).length + 1)}">${esc(kv(c.defines ?? {}))}</textarea></label>
        <label>traced functions (their IR is kept after every pass; * for all, small programs only)<input class="filter" name="trace" value="${esc(c.trace.join(' '))}"></label>
        <label class="inline"><input type="checkbox" name="optimize" ${c.optimize ? 'checked' : ''}> the optimizer (off: -O0)</label>
        <label>runtime profiling (counters the compiler adds after the optimizer; the Profile view shows them)<select name="profile">${[['', 'off'], ['calls', 'calls per function'], ['blocks', 'calls and basic blocks (hot lines)'], ['time', 'calls, blocks and time per function (slower)']].map(([v, t]) => `<option value="${v}" ${(c.profile ?? '') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>the front end's options (JSON)<input class="filter mono" name="options" value="${esc(JSON.stringify(c.options))}"></label>
        <header><h2>Run</h2><span class="sub">runs as ${esc(r.kind)}</span></header>
        <label>arguments (space-separated)<input class="filter" name="args" value="${esc(r.args.join(' '))}"></label>
        <label>stdin<textarea name="stdin" rows="3">${esc(r.stdin)}</textarea></label>
        <div class="row"><button class="btn primary sm" data-save>Save</button><button class="btn sm" data-saverun>Save and compile</button></div>
      </div></div></div>`;
      const val = (n: string) => el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name=${n}]`)!.value;
      const lines = (n: string) => val(n).split('\n').map(s => s.trim()).filter(Boolean);
      el.onclick = guarded(async (e: MouseEvent) => {
        const t = e.target as Element;
        if (!t.closest('[data-save]') && !t.closest('[data-saverun]')) return;
        const defines: Record<string, string> = {};
        for (const l of lines('defines')) {
          const k = l.indexOf('=');
          if (k < 0) defines[l] = '';
          else defines[l.slice(0, k).trim()] = l.slice(k + 1).trim();
        }
        let options: Record<string, unknown>;
        try {
          options = JSON.parse(val('options') || '{}');
        } catch (err) {
          throw new Error(`the options are not JSON: ${(err as Error).message}`);
        }
        await p.update({
          compile: { ...c, sources: lines('sources'), include: lines('include'), defines, trace: val('trace').split(/[\s,]+/).filter(Boolean), optimize: el.querySelector<HTMLInputElement>('[name=optimize]')!.checked, options, profile: el.querySelector<HTMLSelectElement>('[name=profile]')!.value },
          run: { ...r, args: val('args').split(/\s+/).filter(Boolean), stdin: val('stdin') },
        });
        S.rev.edit();
        toast('Saved');
        wb.emit('settings', 'files');
        if (t.closest('[data-saverun]')) await wb.compile();
      });
    },
  };
}
