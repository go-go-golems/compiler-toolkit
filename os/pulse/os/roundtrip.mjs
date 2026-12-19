import { applications } from './applications'
import { presets } from '../presets'
import { score, bass } from './score'
import { requireThat } from './kernel'
import { buildJS as run, printJS } from './author'
import { deepStrictEqual } from 'node:assert'
const buildJS = (body) => run(new Function('patch', body))
for (const app of applications)
  for (const [kind, text] of Object.entries(app.project.programs)) {
    deepStrictEqual(
      JSON.parse(buildJS(printJS(kind, text)).text),
      JSON.parse(text),
    )
  }
for (const p of presets)
  deepStrictEqual(
    JSON.parse(buildJS(printJS('pulse', JSON.stringify(p.program))).text),
    p.program,
  )
const melody = score(
  JSON.stringify({ ...JSON.parse(bass), notes: { 0: null, 1: 69 } }),
)
requireThat(
  melody.plan.events[0] === null && melody.plan.events[1]?.hz === 440,
  'Note edits',
)
console.log('JS round trips and melody passed')
