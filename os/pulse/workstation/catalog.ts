// Build entry only. Evaluate repository builders, never installed packages.
import { examples, exampleFiles } from './apps/examples'
import { desktopApps } from './apps/desktop-apps'
import { PatchSDK } from './sdk'
import { finalizeSource, componentSource } from './runtime'
import { compileComponent } from './jsx'
import { translateBuild } from './trace'
import {
  identity,
  compilerIdentity,
  artifact,
  materialize,
} from '../ctk-js-wasm/artifact'

export async function catalog({ jsx, hosted }, compileHosted) {
  const compilerId = compilerIdentity(jsx, hosted)
  const packages: any[] = [],
    images: Record<string, Uint8Array | string> = {}
  for (const [title, source] of Object.entries(examples)) {
    const files = exampleFiles[title] ?? {}
    let bundle
    new Function('PatchSDK', 'publish', 'files', source)(
      PatchSDK,
      (b) => {
        bundle = { ...b, source }
      },
      Object.freeze(files),
    )
    finalizeSource(bundle, files)
    const headers = {}
    for (const p of bundle.programs) {
      if (p.dialect !== 'ctk-js/1') continue
      const debug = bundle.manifest.debug === true
      p.wire = compileComponent(componentSource(p.wire), debug)
      const id = identity(compilerId, p.wire, debug)
      const image = artifact(id, compileHosted(translateBuild(p.wire)))
      await materialize(id, image)
      images[id.key] = image.bytes
      images['host-' + id.key] = image.descriptor
      headers[p.name] = image.header
    }
    packages.push({
      title,
      bundle,
      headers,
      tool: Object.hasOwn(desktopApps, title) || title === 'Picture Summary',
    })
  }
  console.log(
    packages.length,
    'packages',
    packages.reduce((count, p) => count + Object.keys(p.headers).length, 0),
    'Wasm images',
  )
  return { ...images, catalog: JSON.stringify({ compilerId, packages }) }
}
