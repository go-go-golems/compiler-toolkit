// The PicoCalc's console (UART0 through its CH343, a cdc-acm device) from node, without packages.
//
// The port is configured with stty (115200, raw, no echo, no flow control) and opened non-blocking with node:fs.
// Opening a cdc-acm port raises DTR and RTS together, and closing it drops them together; the CH343's auto-reset
// circuit ignores both (it pulls EN low only for RTS without DTR), so neither resets the board. gb-riscv32's
// tools/gbrv.py explains the circuit.
//
// The firmware's protocol (apps/wasm/p4/firmware/main/app_main.c): one command per line; its reply ends with
// "#OK <command>"; machine-readable lines start with "#JSON ", errors with "#ERR ".

import { execFileSync } from 'node:child_process';
import { closeSync, constants, openSync, readSync, writeSync } from 'node:fs';

export const defaultPort =
  process.env['P4_PORT'] ?? '/dev/serial/by-id/usb-1a86_USB_Single_Serial_5B61091051-if00';

const sleeper = new Int32Array(new SharedArrayBuffer(4));
export function sleep(ms: number): void {
  Atomics.wait(sleeper, 0, 0, ms);
}

export class Port {
  readonly path: string;
  private readonly fd: number;
  private pending = '';
  /** Every line received, for the record. */
  readonly transcript: string[] = [];
  echo = false;

  constructor(path: string = defaultPort) {
    this.path = path;
    execFileSync('stty', [
      '-F', path, '115200', 'raw', 'cs8', '-cstopb', '-parenb', '-crtscts', 'clocal', '-ixon', '-ixoff',
      '-echo', '-echoe', '-echok', '-echoctl', '-echoke',
    ]);
    this.fd = openSync(path, constants.O_RDWR | constants.O_NOCTTY | constants.O_NONBLOCK);
  }

  close(): void {
    closeSync(this.fd);
  }

  private pull(): boolean {
    const buf = Buffer.alloc(4096);
    let got = false;
    for (;;) {
      let n = 0;
      try {
        n = readSync(this.fd, buf, 0, buf.length, null);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EAGAIN') return got;
        throw e;
      }
      if (n <= 0) return got;
      this.pending += buf.subarray(0, n).toString('latin1');
      got = true;
    }
  }

  /** The next complete line, or null after timeoutMs. */
  line(timeoutMs: number): string | null {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const i = this.pending.indexOf('\n');
      if (i >= 0) {
        const l = this.pending.slice(0, i).replace(/\r$/, '');
        this.pending = this.pending.slice(i + 1);
        this.transcript.push(l);
        if (this.echo) process.stderr.write(`  | ${l}\n`);
        return l;
      }
      if (Date.now() > end) return null;
      if (!this.pull()) sleep(5);
    }
  }

  write(text: string): void {
    const b = Buffer.from(text, 'latin1');
    let off = 0;
    while (off < b.length) {
      try {
        off += writeSync(this.fd, b, off, b.length - off);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EAGAIN') throw e;
        sleep(2);
      }
    }
  }

  /** Discards whatever has arrived so far. */
  drain(): void {
    this.pull();
    this.pending = '';
  }

  /** Sends one command and returns its reply lines (without "#OK"). Throws on timeout. */
  command(cmd: string, timeoutMs = 10_000): string[] {
    const word = cmd.trim().split(/\s+/)[0]!;
    this.drain();
    this.write(`\n${cmd}\n`);
    const out: string[] = [];
    const end = Date.now() + timeoutMs;
    for (;;) {
      const l = this.line(Math.max(0, end - Date.now()));
      if (l === null) throw new Error(`no "#OK ${word}" within ${timeoutMs} ms; got:\n${out.join('\n')}`);
      if (l.endsWith(`#OK ${word}`)) return out;
      out.push(l);
    }
  }

  /** The "#JSON" lines of a reply, parsed. */
  static json(lines: readonly string[]): Array<Record<string, unknown>> {
    return lines.filter((l) => l.startsWith('#JSON ')).map((l) => JSON.parse(l.slice(6)) as Record<string, unknown>);
  }

  /** Waits until the firmware answers `info` (after a flash or a reset). */
  waitReady(timeoutMs = 20_000): string[] {
    const end = Date.now() + timeoutMs;
    let last: unknown;
    while (Date.now() < end) {
      try {
        return this.command('info', 3000);
      } catch (e) {
        last = e;
      }
    }
    throw new Error(`the firmware did not answer within ${timeoutMs} ms: ${String(last)}`);
  }
}
