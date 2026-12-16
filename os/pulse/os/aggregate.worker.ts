import { verifyAggregate } from './aggregate'
import { serve } from './service'
let current: ReturnType<typeof verifyAggregate>
serve((m) => {
  if (m.text !== undefined) {
    const a = verifyAggregate(m.text)
    if (m.apply) current = a
    return { work: a.work, values: a.reduce([]) }
  }
  return current.reduce(m.rows)
})
