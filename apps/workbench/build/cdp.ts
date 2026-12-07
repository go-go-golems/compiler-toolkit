// build/cdp.ts — headless Chromium over the DevTools protocol, with node's own WebSocket: no browser-automation package.
// Enough for the smoke tests and the feasibility measurements: open a page, evaluate expressions (awaiting promises),
// collect console messages and exceptions, read the renderer processes' peak memory (VmHWM, Linux).
//
// Chromium runs without its sandbox (--no-sandbox, as Playwright does where user namespaces are off): it opens only the
// pages these scripts build.
//
// The browser: $CHROME, else Playwright's newest chrome-headless-shell (or chromium) under ~/.cache/ms-playwright.

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

export function findChrome(): string {
  if (process.env['CHROME']) return process.env['CHROME'];
  const root = join(homedir(), '.cache', 'ms-playwright');
  const dirs = existsSync(root) ? readdirSync(root) : [];
  const pick = (prefix: string, rel: string) =>
    dirs
      .filter(d => d.startsWith(prefix))
      .sort((a, b) => Number(b.split('-').pop()) - Number(a.split('-').pop()))
      .map(d => join(root, d, rel))
      .find(existsSync);
  const found = pick('chromium_headless_shell-', 'chrome-headless-shell-linux64/chrome-headless-shell') ?? pick('chromium-', 'chrome-linux64/chrome');
  if (!found) throw new Error(`no Chromium: set CHROME, or install Playwright's browsers (${root})`);
  return found;
}

export interface ConsoleEntry {
  type: string;
  text: string;
}

export class Page {
  declare browser: Browser;
  declare session: string;
  declare console: ConsoleEntry[];
  constructor(browser: Browser, session: string) {
    this.browser = browser;
    this.session = session;
    this.console = [];
  }
  send<T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    return this.browser.send<T>(method, params, this.session);
  }
  async goto(url: string, timeoutMs = 60000): Promise<void> {
    const loaded = this.browser.once('Page.loadEventFired', this.session, timeoutMs);
    await this.send('Page.navigate', { url });
    await loaded;
  }
  /** evaluate an expression in the page (a promise is awaited); its value, as JSON */
  async eval<T = unknown>(expr: string, timeoutMs = 600000): Promise<T> {
    // the time limit's timer is cleared when the evaluation settles (else it keeps node alive after the browser closes)
    let timer: ReturnType<typeof setTimeout> | undefined;
    const r = (await Promise.race([
      this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }),
      new Promise((_, rej) => (timer = setTimeout(() => rej(new Error(`eval timed out after ${timeoutMs} ms: ${expr.slice(0, 120)}`)), timeoutMs))),
    ]).finally(() => clearTimeout(timer))) as { result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } };
    if (r.exceptionDetails) throw new Error(`in the page: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value;
  }
  /** wait until `expr` is truthy (polled every 100 ms in the page) */
  async waitFor(expr: string, timeoutMs = 600000): Promise<unknown> {
    return this.eval(`new Promise((ok, no) => { const t0 = Date.now(); const f = () => { let v; try { v = (${expr}); } catch (e) { return no(e); } if (v) ok(v); else if (Date.now() - t0 > ${timeoutMs}) no(new Error('timed out: ' + ${JSON.stringify(expr)})); else setTimeout(f, 100); }; f(); })`, timeoutMs + 5000);
  }
}

type Listener = (params: any, session?: string) => void;

export class Browser {
  declare proc: ChildProcess;
  declare ws: WebSocket;
  declare dir: string;
  declare next: number;
  declare pending: Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>;
  declare listeners: Map<string, Set<Listener>>;
  static async launch(args: string[] = []): Promise<Browser> {
    const b = new Browser();
    b.dir = mkdtempSync(join(tmpdir(), 'ctk-wb-chrome-'));
    b.next = 1;
    b.pending = new Map();
    b.listeners = new Map();
    b.proc = spawn(findChrome(), ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${b.dir}`, '--no-sandbox', '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--mute-audio', ...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], detached: true });
    const url = await new Promise<string>((ok, no) => {
      let err = '';
      const t = setTimeout(() => no(new Error(`Chromium did not start: ${err}`)), 20000);
      b.proc.stderr!.on('data', (d: Buffer) => {
        err += d.toString();
        const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
        if (m) {
          clearTimeout(t);
          ok(m[1]);
        }
      });
      b.proc.on('exit', c => no(new Error(`Chromium exited (${c}): ${err}`)));
    });
    b.ws = new WebSocket(url);
    await new Promise<void>((ok, no) => {
      b.ws.onopen = () => ok();
      b.ws.onerror = () => no(new Error('cannot connect to Chromium'));
    });
    b.ws.onmessage = (e: MessageEvent) => {
      const m = JSON.parse(String(e.data));
      if (m.id !== undefined) {
        const p = b.pending.get(m.id);
        b.pending.delete(m.id);
        if (m.error) p?.reject(new Error(`${m.error.message}${m.error.data ? `: ${m.error.data}` : ''}`));
        else p?.resolve(m.result);
      } else for (const l of b.listeners.get(m.method) ?? []) l(m.params, m.sessionId);
    };
    return b;
  }
  send<T = any>(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<T> {
    const id = this.next++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  on(method: string, l: Listener): () => void {
    let s = this.listeners.get(method);
    if (!s) this.listeners.set(method, (s = new Set()));
    s.add(l);
    return () => s.delete(l);
  }
  once(method: string, session: string | undefined, timeoutMs: number): Promise<any> {
    return new Promise((ok, no) => {
      const t = setTimeout(() => {
        off();
        no(new Error(`timed out waiting for ${method}`));
      }, timeoutMs);
      const off = this.on(method, (p, s) => {
        if (session && s !== session) return;
        clearTimeout(t);
        off();
        ok(p);
      });
    });
  }
  async newPage(): Promise<Page> {
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
    const page = new Page(this, sessionId);
    this.on('Runtime.consoleAPICalled', (p, s) => {
      if (s === sessionId) page.console.push({ type: p.type, text: p.args.map((a: any) => a.value ?? a.description ?? '').join(' ') });
    });
    this.on('Runtime.exceptionThrown', (p, s) => {
      if (s === sessionId) page.console.push({ type: 'exception', text: p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text });
    });
    this.on('Log.entryAdded', (p, s) => {
      if (s === sessionId) page.console.push({ type: `log-${p.entry.level}`, text: `${p.entry.source}: ${p.entry.text}` });
    });
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Log.enable');
    return page;
  }
  /** the peak resident memory (VmHWM, KiB) of each of the browser's processes, by type (renderer, gpu-process, …) */
  peakMemory(): { type: string; pid: number; kib: number }[] {
    const out: { type: string; pid: number; kib: number }[] = [];
    const root = this.proc.pid!;
    const children = (pid: number): number[] => {
      // a child may be any thread's (/proc/<pid>/task/<tid>/children)
      try {
        return readdirSync(`/proc/${pid}/task`).flatMap(t => readFileSync(`/proc/${pid}/task/${t}/children`, 'utf8').trim().split(/\s+/).filter(Boolean).map(Number));
      } catch {
        return [];
      }
    };
    const walk = (pid: number) => {
      try {
        const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split(/[\0 ]/);
        const type = cmd.find(a => a.startsWith('--type='))?.slice(7) ?? 'browser';
        const kib = Number(/VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0);
        out.push({ type, pid, kib });
      } catch {
        /* gone */
      }
      for (const c of children(pid)) walk(c);
    };
    walk(root);
    return out;
  }
  async close(): Promise<void> {
    try {
      await Promise.race([this.send('Browser.close'), new Promise(r => setTimeout(r, 3000))]);
    } catch {
      /* already gone */
    }
    // the browser's own process group (spawned detached): its zygotes and renderers hold our stderr pipe otherwise
    try {
      process.kill(-this.proc.pid!, 'SIGKILL');
    } catch {
      this.proc.kill('SIGKILL');
    }
    this.proc.stderr?.destroy();
    this.ws.close();
    rmSync(this.dir, { recursive: true, force: true });
  }
}
