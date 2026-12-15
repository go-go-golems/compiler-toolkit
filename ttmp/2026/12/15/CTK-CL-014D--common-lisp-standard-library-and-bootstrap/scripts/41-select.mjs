// Build a candidate list from an inert registration log. Running the body
// requires a separate review and a matching digest in 40-ansi-standard.
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { owner } from './40-language.mjs'

const states = new Map(readFileSync('ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv', 'utf8')
  .trimEnd().split('\n').slice(1).map(s => { const [id, , state] = s.split('\t'); return [id, state] }))
const counts = {}, picks = new Map()
for (const line of readFileSync(process.argv[2], 'utf8').split('\n')) {
  if (!line.startsWith('CATALOG\t')) continue
  const [, id, chapter, origin, file, mentions, tags, expr, text, prev] = line.split('\t')
  const printed = JSON.parse(expr), raw = JSON.parse(text), state = states.get(id)
  const row = { id, chapter, origin, file, mentions, tags, printed, raw, prev, state }
  assert(!picks.has(id) && state, id)
  const decision = state !== 'pending' ? state : origin !== 'original' ? origin : owner(chapter).select(row)
  if (decision === 'execute') {
    assert(raw, id)
    assert(!/\(\s*(?:run-program|compile-file|ed|dribble|require|sleep)\b|#\./i.test(raw.replace("\"#.'~S\"", '')), id)
  }
  picks.set(id, decision)
  const group = counts[chapter] ??= {}
  group[decision] = 1 + (group[decision] ?? 0)
}
assert.equal(picks.size, 10551)
const manifest = 'id\treview\n' + [...picks].map(row => row.join('\t') + '\n').join('')
writeFileSync(new URL('./40-reviewed.tsv', import.meta.url), manifest)
console.log(JSON.stringify(counts))
console.log(createHash('sha256').update(manifest).digest('hex'))
