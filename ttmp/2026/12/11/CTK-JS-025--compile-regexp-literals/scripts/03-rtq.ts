import { parse, checkedRuntime } from '../../../../../../apps/js/src/index.ts'
console.log(parse('probe.rtq','builtin Probe(s: String): bool { return IsStrWhiteSpace(SeqCharAt(s, 0)); }').decls[0].name)
console.log(checkedRuntime().callables.has('RegExpCompile'))
