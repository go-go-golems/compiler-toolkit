// terminal.ts — the Run view's terminal: a program's stdout and stderr as they come, and an input line for programs
// that read a line at a time (the SQL console). Plain text, kept to the last 5,000 lines.

import { esc } from './ui.ts';

export class Terminal {
  declare el: HTMLElement;
  declare out: HTMLElement;
  declare input: HTMLInputElement | null;
  declare history: string[];
  declare hpos: number;
  declare onLine: ((line: string) => void) | null;
  constructor(host: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'term';
    this.out = document.createElement('pre');
    this.out.className = 'term-out';
    this.el.appendChild(this.out);
    host.appendChild(this.el);
    this.input = null;
    this.history = [];
    this.hpos = 0;
    this.onLine = null;
  }
  write(text: string, stream: 'out' | 'err' | 'note' = 'out'): void {
    const atEnd = this.el.scrollTop + this.el.clientHeight >= this.el.scrollHeight - 4;
    const span = document.createElement('span');
    if (stream !== 'out') span.className = stream === 'err' ? 'bad' : 'dim';
    span.textContent = text;
    this.out.appendChild(span);
    while (this.out.childNodes.length > 5000) this.out.firstChild!.remove();
    if (atEnd) this.el.scrollTop = this.el.scrollHeight;
  }
  clear(): void {
    this.out.innerHTML = '';
  }
  /** show an input line; Enter sends it to `onLine` (and echoes it) */
  prompt(label: string, onLine: (line: string) => void): void {
    this.onLine = onLine;
    if (!this.input) {
      const row = document.createElement('div');
      row.className = 'term-in';
      row.innerHTML = `<span class="term-p">${esc(label)}</span><input spellcheck="false" autocomplete="off" aria-label="input">`;
      this.el.appendChild(row);
      this.input = row.querySelector('input')!;
      this.input.addEventListener('keydown', e => {
        const inp = this.input!;
        if (e.key === 'Enter') {
          const line = inp.value;
          inp.value = '';
          if (line.trim()) this.history.push(line);
          this.hpos = this.history.length;
          this.write(`${label}${line}\n`, 'note');
          this.onLine?.(line);
        } else if (e.key === 'ArrowUp' && this.hpos > 0) {
          inp.value = this.history[--this.hpos];
          e.preventDefault();
        } else if (e.key === 'ArrowDown' && this.hpos < this.history.length) {
          inp.value = this.history[++this.hpos] ?? '';
          e.preventDefault();
        }
      });
    }
    this.input.focus();
  }
  /** remove the input line */
  closePrompt(): void {
    this.input?.parentElement?.remove();
    this.input = null;
    this.onLine = null;
  }
}
