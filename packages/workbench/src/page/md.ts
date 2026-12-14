// md.ts — a small Markdown renderer (headings, paragraphs, lists, code blocks, tables, quotes; inline code, bold,
// italics, links) for the about box and project notes, and a highlighter for C, JavaScript and IR (ported from IR
// Workbench's site-src/md.js). Links: project:<id> opens a project, file:<path> a file of the open project,
// view:<name> a view, https: a new tab.

import { esc } from './ui.ts';

const C_KW = new Set(
  'auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while _Bool _Complex _Static_assert _Alignas _Alignof _Noreturn _Thread_local bool true false NULL #include #define #if #ifdef #ifndef #else #elif #endif #undef #pragma #error __attribute__'.split(' '),
);
const JS_KW = new Set('const let var function return if else for while do break continue new class extends async await of in typeof instanceof try catch finally throw switch case default true false null undefined this import export from'.split(' '));

export type Lang = 'c' | 'js' | 'ir' | 'asm' | 'wat' | 'text';

/** a language from a file name */
export function langOf(path: string): Lang {
  return /\.(c|h|cc|cpp|hpp)$/.test(path) ? 'c' : /\.(js|ts|typed|json)$/.test(path) ? 'js' : /\.(s|asm)$/.test(path) ? 'asm' : 'text';
}

const RE = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|;;[^\n]*)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*")|(\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?(?:[eE][-+]?\d+)?[uUlLfF]*\b)|(#?[A-Za-z_$][\w$.]*)|(%[\w.]+)|([^\sA-Za-z_$\d'"#%]+)/g;

/** code as HTML with the tk- classes */
export function highlight(code: string, lang: Lang = 'c'): string {
  if (lang === 'text') return esc(code);
  const kw = lang === 'js' ? JS_KW : lang === 'c' ? C_KW : null;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  RE.lastIndex = 0;
  while ((m = RE.exec(code))) {
    out += esc(code.slice(last, m.index));
    const [t, c, s, n, w, v] = m;
    if (c && (lang !== 'asm' || c.startsWith('//'))) out += `<span class="tk-c">${esc(c)}</span>`;
    else if (s) out += `<span class="tk-s">${esc(s)}</span>`;
    else if (n) out += `<span class="tk-n">${esc(n)}</span>`;
    else if (w) {
      if (kw?.has(w)) out += `<span class="tk-k">${w}</span>`;
      else if ((lang === 'ir' || lang === 'wat' || lang === 'asm') && /\./.test(w)) out += `<span class="tk-k">${esc(w)}</span>`;
      else out += esc(w);
    } else if (v) out += `<span class="tk-e">${esc(v)}</span>`;
    else out += `<span class="tk-p">${esc(t)}</span>`;
    last = RE.lastIndex;
  }
  return out + esc(code.slice(last));
}

function inline(s: string): string {
  const codes: string[] = [];
  s = s.replace(/`([^`]+)`/g, (_, c: string) => {
    codes.push(c);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text: string, href: string) => {
    if (/^(project|file|view):/.test(href)) return `<a href="#" class="lablink" data-link="${esc(href)}">${text}</a>`;
    if (/^https?:\/\//.test(href)) return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
    return text;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => `<code>${esc(codes[+i])}</code>`);
}

export function md(text: string): string {
  const lines = String(text).replace(/\r/g, '').split('\n');
  const out: string[] = [];
  let i = 0;
  let para: string[] = [];
  let list: { kind: 'ul' | 'ol'; items: string[] } | null = null;
  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) out.push(`<${list.kind}>${list.items.map(x => `<li>${inline(x)}</li>`).join('')}</${list.kind}>`);
    list = null;
  };
  while (i < lines.length) {
    const l = lines[i];
    const fence = /^```(\w*)/.exec(l);
    if (fence) {
      flushPara();
      flushList();
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i++]);
      i++;
      out.push(`<pre class="src">${highlight(body.join('\n'), (fence[1] || 'text') as Lang)}</pre>`);
      continue;
    }
    const h = /^(#{1,4}) (.*)$/.exec(l);
    if (h) {
      flushPara();
      flushList();
      out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
      i++;
      continue;
    }
    if (/^> /.test(l)) {
      flushPara();
      flushList();
      const body: string[] = [];
      while (i < lines.length && /^>/.test(lines[i])) body.push(lines[i++].replace(/^> ?/, ''));
      out.push(`<div class="callout">${md(body.join('\n'))}</div>`);
      continue;
    }
    if (/^\|.*\|\s*$/.test(l)) {
      flushPara();
      flushList();
      const rows: string[] = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r: string) => r.trim().slice(1, -1).split('|').map(c => c.trim());
      const head = cells(rows[0]);
      const body = rows.slice(/^\|[\s:|-]+\|$/.test(rows[1] ?? '') ? 2 : 1);
      out.push(`<table class="rt doc-t"><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    const li = /^\s*([-*]|\d+\.) (.*)$/.exec(l);
    if (li) {
      flushPara();
      const kind = /\d/.test(li[1]) ? 'ol' : 'ul';
      if (!list || list.kind !== kind) {
        flushList();
        list = { kind, items: [] };
      }
      list.items.push(li[2]);
      i++;
      while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*]|\d+\.) /.test(lines[i])) list.items[list.items.length - 1] += ' ' + lines[i++].trim();
      continue;
    }
    if (/^\s*$/.test(l)) {
      flushPara();
      flushList();
      i++;
      continue;
    }
    flushList();
    para.push(l.trim());
    i++;
  }
  flushPara();
  flushList();
  return out.join('\n');
}
