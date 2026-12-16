import { isString, text } from './array-text.ts';
import { integer } from './bounds.ts';
import { fault, LispFault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import { list, unpack } from './list.ts';
import type { Machine } from './machine.ts';
import { common, enough, matches, merge, translate, wild, wildDirectory, wildPath } from './path-pattern.ts';
import { components, directoryText, filename, isPathname, logicalHost, marked, marker, namestring, parse, pathname, type Directory, type Marker, type Part, type Path } from './pathnames.ts';
import { checked } from './primitives.ts';
import { range, sequence } from './sequences.ts';
import type { Streams } from './streams.ts';
import type { World } from './world.ts';

export function options(w: World, args: Word[], start: number, names: string[]) {
  const opts = parseKeywords(w, args, start, names.map(s => w.keyword(s)));
  return (key: string) => opts.get(w.keyword(key));
}

export function installPathnames(w: World, machine: Machine, streams: Pick<Streams, 'file'>) {
  const h = w.heap, nil = w.nil, kw = (s: string) => w.keyword(s);
  const hosts = new Map<string, [Path, Path][]>();
  const special = w.cl('*DEFAULT-PATHNAME-DEFAULTS*');
  w.symbol(special).special = true;
  if (!w.symbol(special).value.bound) machine.assign(special, pathname(w, parse('')));
  const string = (x: Word) => isString(h, x) ? text(h, x) : typeFault(w, x, 'STRING', 'expected a string');
  function of(x: Word): Path {
    if (isPathname(w, x)) return components(w, x);
    if (isString(h, x)) return parse(text(h, x));
    const file = streams.file(x);
    if (file) return components(w, file.path);
    typeFault(w, x, list(h, [w.cl('OR'), w.cl('PATHNAME'), w.cl('STRING'), w.cl('FILE-STREAM')]),
      'expected a pathname designator');
  }
  function host(x: Word): string {
    if (isString(h, x)) return logicalHost(text(h, x));
    const p = of(x);
    if (!p.logical || typeof p.host !== 'string') typeFault(w, x, 'LOGICAL-PATHNAME', 'expected a logical host');
    return p.host;
  }
  const defaults = () => of(machine.value(special));
  function physical(p: Path): Path {
    // A rule can repeatedly transform paths on its own host until an
    // earlier, more specific rule applies. Only repeated states are cycles.
    const seen = new Set<string>();
    while (p.logical) {
      const name = String(p.host);
      const entry = hosts.get(name)?.find(([from]) => matches(p, from));
      const key = JSON.stringify(p);
      if (!entry || seen.has(key))
        fault(entry ? 'circular logical pathname translations' : 'no logical pathname translation',
          'FILE-ERROR', { PATHNAME: pathname(w, p) });
      seen.add(key);
      p = translate(p, ...entry);
    }
    return p;
  }
  function value(x: Part, convert = false): Word {
    if (x === null) return nil;
    if (typeof x === 'string') return h.string(convert ? common(x) : x);
    return 'key' in x ? kw(x.key) : h.integer(BigInt(x.version));
  }
  function directories(d: Directory, convert: boolean): Word {
    if (!d) return nil;
    if (d === 'UNSPECIFIC') return kw(d);
    return h.scope(keep => list(h, [kw(d.absolute ? 'ABSOLUTE' : 'RELATIVE'), ...d.parts.map(x => keep(value(x, convert)))]));
  }
  function part(x: Word, allowed: Marker[], convert: (s: string) => string): Part {
    if (x === nil) return null;
    for (const key of allowed) if (x === kw(key)) return marker(key);
    return convert(string(x));
  }
  function version(x: Word): Part {
    if (integer(h.kind(x)) && h.integerValue(x) > 0n) return { version: String(h.integerValue(x)) };
    if (x === nil) return null;
    for (const key of ['WILD', 'NEWEST', 'UNSPECIFIC'] as const) if (x === kw(key)) return marker(key);
    fault('invalid pathname version');
  }
  function directory(x: Word, convert: (s: string) => string): Directory {
    if (x === nil) return null;
    if (x === kw('UNSPECIFIC')) return 'UNSPECIFIC';
    if (x === kw('WILD')) return { absolute: true, parts: [marker('WILD-INFERIORS')] };
    if (isString(h, x)) return { absolute: true, parts: [convert(text(h, x))] };
    const [lead, ...items] = unpack(w, x);
    if (lead !== kw('RELATIVE') && lead !== kw('ABSOLUTE')) fault('invalid pathname directory origin');
    const parts: Part[] = [];
    for (const item of items) {
      const token = part(item, ['UP', 'BACK', 'WILD', 'WILD-INFERIORS'], convert);
      if (!token) fault('invalid pathname directory element');
      parts.push(token);
    }
    return { absolute: lead === kw('ABSOLUTE'), parts };
  }
  function commonCase(x = kw('LOCAL')) {
    if (x !== kw('LOCAL') && x !== kw('COMMON')) fault('expected :LOCAL or :COMMON pathname case');
    return x === kw('COMMON');
  }
  const fields = ['host', 'device', 'directory', 'name', 'type', 'version'] as const;
  machine.define('MAKE-PATHNAME', [0], args => {
    const opt = options(w, args, 0, [...fields.map(s => s.toUpperCase()), 'CASE', 'DEFAULTS']);
    const base = opt('DEFAULTS') === undefined ? { ...parse(''), host: defaults().host } : of(opt('DEFAULTS')!);
    const supplied = opt('HOST');
    const hostName = supplied === undefined ? base.host : part(supplied, ['UNSPECIFIC', 'WILD'], s => s);
    const logical = typeof hostName === 'string' && (hosts.has(hostName.toUpperCase()) ||
      base.logical && base.host === hostName.toUpperCase());
    const flip = commonCase(opt('CASE'));
    const convert = (s: string) => logical ? s.toUpperCase() : flip ? common(s) : s;
    const p: Path = { ...base, logical, host: logical ? String(hostName).toUpperCase() : hostName };
    if (logical) p.device = marker('UNSPECIFIC');
    for (const field of ['name', 'type', 'device'] as const) {
      const x = opt(field.toUpperCase());
      if (x !== undefined) p[field] = part(x, ['UNSPECIFIC', 'WILD'], convert);
    }
    const dir = opt('DIRECTORY'), v = opt('VERSION');
    if (dir !== undefined) {
      const d = directory(dir, convert);
      // MAKE-PATHNAME applies :DEFAULTS only to unsupplied components.
      // A supplied relative directory stays relative until MERGE-PATHNAMES.
      p.directory = d;
      if (d && d !== 'UNSPECIFIC' && d.parts.some((part, i) =>
        (marked(part, 'UP') || marked(part, 'BACK')) &&
        (i === 0 ? d.absolute : marked(d.parts[i - 1], 'WILD-INFERIORS'))))
        fault('invalid pathname directory traversal', 'FILE-ERROR', { PATHNAME: pathname(w, p) });
    }
    if (v !== undefined) p.version = version(v);
    return [pathname(w, p)];
  });
  machine.define('PATHNAME', 1, ([x]) => [isPathname(w, x) ? x : streams.file(x)?.path ?? pathname(w, of(x))]);
  machine.define('PATHNAMEP', 1, ([x]) => [isPathname(w, x) ? w.t : nil]);
  for (const field of fields) machine.define('PATHNAME-' + field.toUpperCase(), field === 'version' ? 1 : [1], args => {
    const p = of(args[0]), convert = commonCase(options(w, args, 1, ['CASE'])('CASE')) && !p.logical;
    return [field === 'directory' ? directories(p.directory, convert) : value(p[field], convert)];
  });
  machine.define('PARSE-NAMESTRING', [1], args => {
    const [x, hostArg = nil, base = machine.value(special)] = args;
    const opt = options(w, args, Math.min(3, args.length), ['START', 'END', 'JUNK-ALLOWED']);
    const hostName = hostArg === nil ? undefined : host(hostArg);
    const d = of(base);
    if (!isString(h, x)) return [isPathname(w, x) ? x : pathname(w, of(x)), opt('START') ?? 0n];
    const { start, end } = range(w, sequence(w, x), opt('START'), opt('END'));
    try {
      const p = parse(text(h, x, start, end), hostName ?? (d.logical ? String(d.host) : undefined));
      if (hostName && p.host !== hostName) fault('pathname host mismatch', 'PARSE-ERROR');
      return [pathname(w, p), h.integer(BigInt(end))];
    } catch (e) {
      if (e instanceof LispFault && e.type === 'PARSE-ERROR' && (opt('JUNK-ALLOWED') ?? nil) !== nil)
        return [nil, h.integer(BigInt(start))];
      throw e;
    }
  });
  machine.define('MERGE-PATHNAMES', [1, 3], ([x, base, v]) => [
    pathname(w, merge(of(x), base === undefined ? defaults() : of(base), v === undefined ? undefined : version(v)))]);
  machine.define('ENOUGH-NAMESTRING', [1, 2], ([x, base]) =>
    [h.string(enough(of(x), base === undefined ? defaults() : of(base)))]);
  machine.define('NAMESTRING', 1, ([x]) => [h.string(namestring(of(x)))]);
  machine.define('FILE-NAMESTRING', 1, ([x]) => [h.string(filename(of(x)))]);
  machine.define('DIRECTORY-NAMESTRING', 1, ([x]) => [h.string(directoryText(of(x)))]);
  machine.define('HOST-NAMESTRING', 1, ([x]) => {
    const name = of(x).host;
    return [h.string(typeof name === 'string' ? name : '')];
  });
  machine.define('WILD-PATHNAME-P', [1, 2], ([x, field = nil]) => {
    const p = of(x), key = fields.find(s => field === kw(s.toUpperCase()));
    if (!key && field !== nil) fault('invalid pathname field');
    const result = !key ? wildPath(p) : key === 'directory' ? wildDirectory(p.directory) : wild(p[key]);
    return [result ? w.t : nil];
  });
  machine.define('PATHNAME-MATCH-P', 2, ([x, y]) => [matches(of(x), of(y)) ? w.t : nil]);
  machine.define('TRANSLATE-PATHNAME', [3], args => {
    options(w, args, 3, []);
    return [pathname(w, translate(of(args[0]), of(args[1]), of(args[2])))];
  });
  machine.define('LOGICAL-PATHNAME', 1, ([x]) => {
    let p;
    try { p = of(x); }
    catch (e) {
      if (e instanceof LispFault && e.type === 'PARSE-ERROR') typeFault(w, x, 'LOGICAL-PATHNAME', 'invalid logical pathname');
      throw e;
    }
    if (!p.logical) typeFault(w, x, 'LOGICAL-PATHNAME', 'expected a logical pathname');
    return [isPathname(w, x) ? x : pathname(w, p)];
  });
  machine.define('TRANSLATE-LOGICAL-PATHNAME', [1], args => {
    options(w, args, 1, []);
    const p = of(args[0]);
    return [!p.logical && isPathname(w, args[0]) ? args[0] : pathname(w, physical(p))];
  });
  const translations = w.cl('LOGICAL-PATHNAME-TRANSLATIONS');
  machine.install(w.setter(translations), checked('SETF LOGICAL-PATHNAME-TRANSLATIONS', 2, ([rules, x]) => {
    const name = host(x), pairs: [Path, Path][] = [];
    for (const rule of unpack(w, rules)) {
      const [a, b] = unpack(w, rule);
      if (b === undefined) fault('expected two pathname translation templates');
      const from = isString(h, a) ? parse(text(h, a), name) : of(a);
      if (from.host !== name) fault('translation source must use its logical host');
      pairs.push([from, of(b)]);
    }
    hosts.set(name, pairs);
    return [rules];
  }));
  machine.define('LOGICAL-PATHNAME-TRANSLATIONS', 1, ([x]) => h.scope(keep => {
    const rules = hosts.get(host(x));
    if (!rules) fault('undefined logical pathname host', 'TYPE-ERROR', { DATUM: x });
    return [list(h, rules.map(([a, b]) => keep(list(h, [keep(pathname(w, a)), keep(pathname(w, b))]))))];
  }));
  machine.define('LOAD-LOGICAL-PATHNAME-TRANSLATIONS', 1, ([x]) => {
    if (!hosts.has(host(x))) fault('no translation source for logical pathname host', 'ERROR');
    return [nil];
  });
  machine.define('USER-HOMEDIR-PATHNAME', [0, 1], () => [nil]);
  return { of, defaults, physical, hosts };
}
