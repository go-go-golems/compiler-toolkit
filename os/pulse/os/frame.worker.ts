import { verifyFrame } from './frame'
import { serve } from './service'
let frame: ReturnType<typeof verifyFrame>
serve((m) => {
  if (m.text !== undefined) {
    const f = verifyFrame(m.text)
    if (m.apply) frame = f
    return { work: f.work, primitives: f.primitives }
  }
  return frame.render(m)
})
