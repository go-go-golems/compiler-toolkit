import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import type { World } from './world.ts';

// Keywords have their own representation. A string such as "WILD" remains
// different from :WILD. Decimal versions never pass through a JS number.
export type Marker = 'UNSPECIFIC' | 'NEWEST' | 'WILD' | 'WILD-INFERIORS' | 'UP' | 'BACK';
export type Part = string | null | { key: Marker } | { version: string };
export type Directory = { absolute: boolean; parts: Part[] } | 'UNSPECIFIC' | null;
export type Path = { logical: boolean; host: Part; device: Part; directory: Directory;
  name: Part; type: Part; version: Part };
export const marker = (key: Marker): Part => ({ key });
export const marked = (x: Part, key: Marker) =>
  x !== null && typeof x !== 'string' && 'key' in x && x.key === key;
export const same = (x: Part, y: Part) => x === y || JSON.stringify(x) === JSON.stringify(y);

function syntax(message: string): never { fault(message, 'PARSE-ERROR'); }
export function logicalHost(host: string) {
  if (!/^[A-Za-z0-9-]+$/.test(host)) syntax('invalid logical pathname host');
  return host.toUpperCase();
}

function token(text: string, logical: boolean, directory = false): Part {
  if (text === '*') return marker('WILD');
  if (directory && text === '**') return marker('WILD-INFERIORS');
  if (directory && text === '..' && !logical) return marker('UP');
  if (logical && (!/^[A-Z0-9*-]+$/.test(text) || text.includes('**')))
    syntax('invalid logical pathname component');
  return text;
}

export function parse(source: string, defaultHost?: string): Path {
  if (source.includes('\0')) syntax('NUL in pathname');
  const prefix = /^([A-Za-z0-9-]+):/.exec(source);
  const host = prefix ? logicalHost(prefix[1]) : defaultHost ?? null;
  const logical = host !== null;
  const body = logical ? source.slice(prefix?.[0].length ?? 0).toUpperCase() : source;
  const sep = logical ? ';' : '/';
  const absolute = logical ? !body.startsWith(';') : body.startsWith('/');
  const pieces = body.split(sep);
  let last = pieces.pop()!;
  if (pieces[0] === '') pieces.shift();
  if (!logical && (last === '.' || last === '..')) {
    pieces.push(last);
    last = '';
  }
  const parts: Part[] = [];
  for (const piece of pieces) {
    if (!logical && (!piece || piece === '.')) continue;
    parts.push(token(piece, logical, true));
  }
  const directory = absolute || pieces.length || (logical && body.startsWith(';'))
    ? { absolute, parts } : null;
  let name: Part = null, type: Part = null, version: Part = null;
  if (last && logical) {
    const fields = last.split('.');
    if (fields.length > 3) syntax('too many logical file fields');
    if (fields[0]) name = token(fields[0], true);
    if (fields[1]) type = token(fields[1], true);
    const v = fields[2];
    if (v === '*') version = marker('WILD');
    else if (v === 'NEWEST') version = marker('NEWEST');
    else if (v) {
      if (!/^[0-9]+$/.test(v) || BigInt(v) === 0n) syntax('invalid logical pathname version');
      version = { version: String(BigInt(v)) };
    }
  } else if (last) {
    const dot = last.lastIndexOf('.');
    if (dot > 0) type = token(last.slice(dot + 1), false);
    name = token(dot > 0 ? last.slice(0, dot) : last, false);
    version = marker('NEWEST');
  }
  return { logical, host, device: logical ? marker('UNSPECIFIC') : null, directory, name, type, version };
}

function spell(x: Part): string {
  if (x === null || typeof x === 'string') return x ?? '';
  if ('version' in x) return x.version;
  switch (x.key) {
    case 'WILD': return '*';
    case 'WILD-INFERIORS': return '**';
    case 'BACK': case 'UP': return '..';
    case 'NEWEST': return 'NEWEST';
    case 'UNSPECIFIC': return '';
  }
}

export function filename(p: Path) {
  let s = spell(p.name);
  const version = p.logical ? spell(p.version) : '';
  if (version || p.type !== null && !marked(p.type, 'UNSPECIFIC')) s += '.' + spell(p.type);
  if (version) s += '.' + version;
  return s;
}
export function directoryText(p: Path) {
  const d = p.directory;
  if (!d || d === 'UNSPECIFIC') return '';
  const sep = p.logical ? ';' : '/';
  let result = p.logical ? (d.absolute ? '' : ';') : (d.absolute ? '/' : '');
  for (const part of d.parts) result += spell(part) + sep;
  return result;
}
export function namestring(p: Path) {
  return (p.logical ? spell(p.host) + ':' : '') + directoryText(p) + filename(p);
}

// Store a canonical, private component tuple. It has no file-system authority
// or references to a particular package, stream or translation environment.
export function pathname(w: World, p: Path): Word {
  const { logical, host, device, directory, name, type, version } = p;
  const tuple = JSON.stringify([logical, host, device, directory, name, type, version]);
  return w.heap.allocate('record', [w.cl(logical ? 'LOGICAL-PATHNAME' : 'PATHNAME'), w.heap.string(tuple)]);
}
export function isPathname(w: World, x: Word) {
  const h = w.heap;
  if (h.kind(x) !== 'record' || h.length(x) !== 2) return false;
  const tag = h.get(x, 0);
  return tag === w.cl('PATHNAME') || tag === w.cl('LOGICAL-PATHNAME');
}
// EQUALP only descends types specified by the standard. Pathnames use the
// host's EQUAL rule, including case sensitivity on the physical host.
export function pathnameKey(w: World, x: Word, _fold: boolean): string {
  return w.heap.text(w.heap.get(x, 1));
}
export function components(w: World, x: Word): Path {
  const [logical, host, device, directory, name, type, version] = JSON.parse(pathnameKey(w, x, false));
  return { logical, host, device, directory, name, type, version };
}
export const parsePathname = (w: World, source: string) => pathname(w, parse(source));
export const pathnameText = (w: World, x: Word) => namestring(components(w, x));
