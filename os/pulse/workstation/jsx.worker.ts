import { serve } from '../os/service'
import { compileComponent } from './jsx'

serve(({ source, debug }) => {
  try {
    return compileComponent(source, debug)
  } catch (e: any) {
    if (e.diagnostic) return { diagnostic: e.diagnostic }
    throw e
  }
})
