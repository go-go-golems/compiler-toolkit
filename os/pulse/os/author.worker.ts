import { serve } from './service'
import { buildJS } from './author'
;(self as any).start = (run) => serve(() => buildJS(run))
