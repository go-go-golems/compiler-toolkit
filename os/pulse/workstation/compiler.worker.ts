import { serve } from '../os/service'
import { compilePulse } from '../os/compile'
import { compileBrush } from './brush'
serve((x) =>
  x.brushes
    ? x.brushes.map((p) => {
        try {
          return { bytes: compileBrush(p) }
        } catch (e) {
          return { error: String(e) }
        }
      })
    : compilePulse(x),
)
