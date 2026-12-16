import { lowerText, upperText } from './characters.ts';
import { fault } from './faults.ts';
import { marked, marker, namestring, same, type Directory, type Part, type Path } from './pathnames.ts';

export function merge(p: Path, defaults: Path, version: Part = marker('NEWEST')): Path {
  let directory = p.directory;
  const base = defaults.directory;
  if (directory && directory !== 'UNSPECIFIC' && !directory.absolute && base && base !== 'UNSPECIFIC') {
    const parts = base.parts.slice();
    for (const part of directory.parts) {
      if (marked(part, 'BACK') && parts.length && typeof parts[parts.length - 1] === 'string') parts.pop();
      else parts.push(part);
    }
    directory = { absolute: base.absolute, parts };
  }
  return { logical: p.host === null ? defaults.logical : p.logical,
    host: p.host ?? defaults.host, device: p.device ?? (p.host === null || same(p.host, defaults.host) ? defaults.device : null),
    directory: directory ?? base, name: p.name ?? defaults.name, type: p.type ?? defaults.type,
    version: p.version ?? (p.name === null ? defaults.version : null) ?? version };
}

export function enough(p: Path, defaults: Path): string {
  if (!same(p.host, defaults.host) || !same(p.device, defaults.device)) return namestring(p);
  const d = p.directory, b = defaults.directory;
  if (!d || !b || d === 'UNSPECIFIC' || b === 'UNSPECIFIC' || d.absolute !== b.absolute ||
      b.parts.length > d.parts.length || !b.parts.every((x, i) => same(x, d.parts[i]))) return namestring(p);
  const parts = d.parts.slice(b.parts.length);
  return namestring({ ...p, directory: parts.length || p.logical ? { absolute: false, parts } : null });
}

export const wild = (x: Part) => marked(x, 'WILD') || marked(x, 'WILD-INFERIORS') ||
  typeof x === 'string' && x.includes('*');
export function wildDirectory(d: Directory) {
  return !!d && d !== 'UNSPECIFIC' && d.parts.some(wild);
}
export function wildPath(p: Path) {
  return wildDirectory(p.directory) || [p.host, p.device, p.name, p.type, p.version].some(wild);
}

// Match star-delimited fragments without compiling an untrusted regular
// expression. Intermediate captures use the leftmost possible boundary.
function capture(source: Part, pattern: Part): Part[] | undefined {
  if (pattern === null || marked(pattern, 'WILD')) return [source];
  if (typeof pattern !== 'string' || !pattern.includes('*')) return same(source, pattern) ? [] : undefined;
  if (typeof source !== 'string') return;
  const fragments = pattern.split('*');
  if (!source.startsWith(fragments[0])) return;
  let start = fragments[0].length;
  const result: string[] = [];
  for (let i = 1; i < fragments.length; i++) {
    const token = fragments[i];
    const end = i === fragments.length - 1 ? source.length - token.length : source.indexOf(token, start);
    if (end < start || !source.startsWith(token, end)) return;
    result.push(source.slice(start, end));
    start = end + token.length;
  }
  return result;
}

// A :WILD-INFERIORS matches zero or more whole directories. Resume at the
// last wildcard and extend its capture by one whenever a suffix fails.
function directories(d: Directory, pattern: Directory): Part[][] | undefined {
  if (!pattern) return d && d !== 'UNSPECIFIC' ? [d.parts] : [];
  if (d === 'UNSPECIFIC' || pattern === 'UNSPECIFIC') return d === pattern ? [] : undefined;
  if ((d?.absolute ?? false) !== pattern.absolute) return;
  const src = d?.parts ?? [], pat = pattern.parts, groups: Part[][] = [];
  let i = 0, j = 0, star = -1, start = 0, end = 0, reset = 0;
  while (i < src.length || j < pat.length) {
    if (j < pat.length && marked(pat[j], 'WILD-INFERIORS')) {
      if (star !== -1) groups[reset] = src.slice(start, end);
      star = j++;
      start = end = i;
      reset = groups.length;
      groups.push([]);
      continue;
    }
    const found = i < src.length && j < pat.length ? capture(src[i], pat[j]) : undefined;
    if (found) {
      if (found.length) groups.push(found);
      i++;
      j++;
    } else if (star !== -1 && end < src.length) {
      j = star + 1;
      i = ++end;
      groups.length = reset + 1;
    } else return;
  }
  if (star !== -1) groups[reset] = src.slice(start, end);
  return groups;
}

function match(p: Path, from: Path) {
  const dirs = directories(p.directory, from.directory);
  const name = capture(p.name, from.name), type = capture(p.type, from.type), version = capture(p.version, from.version);
  if (!dirs || !name || !type || !version || !capture(p.host, from.host) || !capture(p.device, from.device)) return;
  return { dirs, name, type, version };
}
export const matches = (p: Path, pattern: Path) => match(p, pattern) !== undefined;

// :COMMON maps unmixed lower and upper case to one another on our physical
// host. Logical names already use common case.
export function common(x: string) {
  const lower = /[a-z]/.test(x), upper = /[A-Z]/.test(x);
  return lower === upper ? x : lower ? upperText(x) : lowerText(x);
}

export function translate(p: Path, from: Path, to: Path): Path {
  const matchData = match(p, from);
  if (!matchData) fault('source does not match pathname template');
  const change = (x: Part) => typeof x !== 'string' || p.logical === to.logical ? x :
    to.logical ? x.toUpperCase() : common(x);
  function replace(dest: Part, src: Part, captured: Part[]): Part {
    if (dest === null) return change(src);
    if (marked(dest, 'WILD')) return change(captured[0] ?? src);
    if (typeof dest !== 'string' || !dest.includes('*')) return dest;
    let index = 0;
    return dest.replace(/\*/g, () => {
      const value = change(captured[index++] ?? src);
      if (typeof value !== 'string') fault('pathname template requires a string capture');
      return value;
    });
  }
  let directory = to.directory;
  if (directory === null) {
    const d = p.directory;
    directory = d && d !== 'UNSPECIFIC' ? { absolute: d.absolute, parts: d.parts.map(change) } : d;
  } else if (directory !== 'UNSPECIFIC') {
    let index = 0;
    const source = p.directory && p.directory !== 'UNSPECIFIC' ? p.directory.parts : [];
    const parts: Part[] = [];
    for (const [i, x] of directory.parts.entries()) {
      if (!wild(x)) { parts.push(x); continue; }
      const group = matchData.dirs[index++] ?? source.slice(i);
      if (marked(x, 'WILD-INFERIORS')) for (const part of group) parts.push(change(part));
      else parts.push(replace(x, source[i] ?? null, group));
    }
    directory = { absolute: directory.absolute, parts };
  }
  return { ...to, directory, name: replace(to.name, p.name, matchData.name),
    type: replace(to.type, p.type, matchData.type), version: replace(to.version, p.version, matchData.version) };
}
