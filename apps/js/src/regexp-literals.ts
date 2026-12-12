// Compile deterministic regexp literals through rtq. Only the two word-engine entry points change in the
// program's private runtime. The observable exec protocol, including @@split's sticky clone, stays in rtq.
import type { AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { IgnIR } from './ir.ts';
import { checkedRuntime } from './rtq/classes.ts';
import { check } from './rtq/check.ts';
import { runtimeSources } from './rtq/sources.ts';
import { parse } from './rtq/syntax.ts';

// One consuming class. Limit raw members to printable ASCII and escapes to punctuation. The two
// ends of a range are single code units. Reject other escapes before interpreting any of their text.
function predicate(atom: string): string | null {
  if (atom === '\\s') return 'IsStrWhiteSpace(u)';
  if (atom === '\\d') return 'ReIsDecimalDigit(u)';
  if (/^\\[().*+?]$/.test(atom)) return 'u == ' + atom.charCodeAt(1);
  if (!atom.startsWith('[') || !atom.endsWith(']') || /[^\x20-\x7e]/.test(atom)) return null;
  const negative = atom[1] === '^';
  const members = atom.slice(negative ? 2 : 1, -1);
  const tests: string[] = [];
  let i = 0;
  function unit(): number {
    const c = members[i++];
    if (c === '\\') {
      const escaped = members[i++];
      return escaped && !/[a-zA-Z0-9]/.test(escaped) ? escaped.charCodeAt(0) : -1;
    }
    return c && c !== ']' ? c.charCodeAt(0) : -1;
  }
  while (i < members.length) {
    const lo = unit();
    if (lo < 0) return null;
    if (members[i] === '-' && i + 1 < members.length) {
      i++;
      const hi = unit();
      if (hi < lo) return null;
      tests.push('(u >= ' + lo + ' && u <= ' + hi + ')');
    } else tests.push('u == ' + lo);
  }
  // Repetitions in a class are immaterial. Bound expression depth by the printable alphabet.
  if (!tests.length || tests.length > 0x7e - 0x20 + 1) return null;
  return (negative ? '!' : '') + '(' + tests.join(' || ') + ')';
}

function matcher(source: string, id: number) {
  const anchored = source.startsWith('^');
  const end = source.endsWith('$');
  let atom = source.slice(anchored ? 1 : 0, end ? -1 : undefined);
  const capture = atom.startsWith('(') && atom.endsWith(')');
  if (capture) atom = atom.slice(1, -1);
  const prefix = atom.startsWith('\\(') && atom[2] === '[';
  if (prefix) atom = atom.slice(2);
  const repeat = atom.endsWith('+') && atom !== '\\+';
  if (repeat) atom = atom.slice(0, -1);
  const test = predicate(atom);
  if (!test) return null;
  const count = capture ? 2 : 1;
  return {
    compile: `if (p.length == ${source.length} && StringEqual(p, ${JSON.stringify(source)})) {
      return new RegExpData{source: p, program: AllocateWords(1, -${id}), flags: bits, captureCount: ${count}, registerCount: 0};
    }`,
    dispatch: `if (op == -${id}) { return LiteralMatch${id}(data, Flatten(subject), start); }`,
    code: `
macro LiteralAccept${id}(u: int32): bool {
  return ${test};
}
builtin LiteralMatch${id}(data: RegExpData, s: String, start: int32): Object {
  const n: int32 = s.length;
  if (start < 0 || start > n${anchored ? ' || start != 0' : ''}) { return NullConstant(); }
  let p: int32 = start;
  while (p < n) {
    let q: int32 = p;
    ${prefix ? 'if (SeqCharAt(s, p) == 40) { q = p + 1; } else { q = n; }' : ''}
    if (q < n && LiteralAccept${id}(SeqCharAt(s, q))) {
      q = q + 1;
      ${repeat ? `while (q < n && LiteralAccept${id}(SeqCharAt(s, q))) { q = q + 1; }` : ''}
      ${end ? 'if (q == n) {' : ''}
        const out: FixedArray = AllocateWords(${2 * count}, 0);
        ReSetWord(out, 0, p);
        ReSetWord(out, 1, q);
        ${capture ? 'ReSetWord(out, 2, p); ReSetWord(out, 3, q);' : ''}
        return out;
      ${end ? '}' : ''}
      ${end && repeat && !prefix ? 'p = q;' : ''}
    }
    ${anchored ? 'break;' : 'if ((data.flags & FlagSticky()) != 0) { break; } p = p + 1;'}
  }
  return NullConstant();
}`,
  };
}

export function literalRuntime(module: ModuleOf<IgnIR>) {
  const sources = new Set<string>();
  for (const f of module.fns)
    for (const v of f.values() as AnyValue[])
      if (v.kind === 'regexp' && /^[gy]*$/.test(v.attrs.flags)) sources.add(v.attrs.pattern);
  const matches = [];
  for (const source of sources) {
    const m = matcher(source, matches.length + 1);
    if (m) matches.push(m);
  }
  if (!matches.length) return checkedRuntime();

  // Word zero is always a nonnegative opcode in the ordinary compiler. Negative words are local to
  // this compilation. No JSRegExp or RegExpData crosses the boundary between runtime modules.
  const files = runtimeSources().map(f => parse(f.file, f.source));
  for (const f of files)
    for (const d of f.decls)
      if (d.kind === 'builtin' && (d.name === 'RegExpCompile' || d.name === 'RegExpExecRaw')) d.name += 'Words';
  files.push(parse('regexp-literals.rtq', `
builtin RegExpCompile(pattern: String, flags: String): RegExpData {
  const bits: int32 = RegExpParseFlags(flags);
  if ((bits & (FlagGlobal() | FlagSticky())) == bits) {
    const p: String = Flatten(pattern);
    ${matches.map(m => m.compile).join('\n')}
  }
  return RegExpCompileWords(pattern, flags);
}
builtin RegExpExecRaw(data: RegExpData, subject: String, start: int32): Object {
  const op: int32 = ReWord(data.program, 0);
  ${matches.map(m => m.dispatch).join('\n')}
  return RegExpExecRawWords(data, subject, start);
}
${matches.map(m => m.code).join('\n')}
`));
  return check(files);
}
