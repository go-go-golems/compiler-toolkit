import { policy } from '../os/kernel'
import { linkHosted } from '../ctk-js-wasm/session'
import { serve } from '../os/service'

// A fresh opaque worker per simulation. No desktop objects enter this realm.
serve(({ image, tasks, params }) => {
  let select
  const session = linkHosted(image, {
    publish: (fn) => {
      select = fn
    },
  })
  session.runtime.fuel = policy.work
  session.runtime.main()
  if (typeof select !== 'function')
    throw Error('Declare function select(queue, params)')
  const remaining = tasks.slice()
  const order: string[] = []
  while (remaining.length) {
    const queue = {
      tasks: remaining.map((t) => ({ ...t })),
      highestPriority: () =>
        remaining.reduce((a, b) => (a.priority >= b.priority ? a : b)).id,
    }
    const id = select(queue, params)
    const at = remaining.findIndex((t) => t.id === id)
    if (at < 0) throw Error('select must return a remaining task ID')
    order.push(id)
    remaining.splice(at, 1)
  }
  return {
    order,
    wasm: {
      bytes: image.bytes.length,
      calls: session.stats.get('select')?.calls,
    },
  }
})
