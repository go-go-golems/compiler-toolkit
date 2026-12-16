import { build } from 'esbuild'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { singleHtml, packBlob } from '@go-go-golems/ctk-workbench/build'

export async function bundle(entry) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    minify: true,
    jsx: 'automatic',
    conditions: ['ctk-source'],
    nodePaths: ['node_modules'],
    platform: 'browser',
  })
  return result.outputFiles[0].text
}
const css = await readFile(
  new URL(import.meta.resolve('@go-go-golems/ctk-workbench/workbench.css')),
  'utf8',
)
export async function documentPage({
  name,
  title,
  entry,
  styles,
  workers,
  resources = {},
  hosted,
  slopRuntime = false,
  liveApp,
  isolatedFrames = false,
  out = 'dist',
  body = '<div id="app"><header></header><main class="dock"></main></div>',
}) {
  const scripts = Object.fromEntries(
    await Promise.all(
      Object.entries(workers).map(async ([key, path]) => [
        key,
        await bundle(path),
      ]),
    ),
  )
  const assets =
    typeof resources === 'function' ? await resources(scripts) : resources
  const page = singleHtml({
    title,
    connect: "'none'",
    body,
    css:
      css +
      (await Promise.all(styles.map((file) => readFile(file, 'utf8')))).join(
        '\n',
      ),
    scripts: [await bundle(entry)],
    blobs: Object.fromEntries(
      Object.entries({ ...assets, ...scripts }).map(([k, t]) => [
        k,
        packBlob(t),
      ]),
    ),
  })
  // Chrome file URLs require a data URL for the worklet. Only bundled code uses this scheme.
  const html = page.replace(
    "'wasm-unsafe-eval' blob:",
    "'wasm-unsafe-eval' blob: data:" +
      (isolatedFrames ? '; frame-src data:' : ''),
  )
  await mkdir(out, { recursive: true })
  const output = out + '/' + name + '.html'
  await writeFile(output, html)
  console.log(output, Buffer.byteLength(html), 'bytes')
  async function publish(folder, source, live) {
    const dest = join('dist', folder)
    await mkdir(dest, { recursive: true })
    const manifest = await readFile(join(source, 'app.json'))
    await writeFile(join(dest, 'app.json'), manifest)
    const { actor } = JSON.parse(manifest)
    if (actor)
      await writeFile(join(dest, actor), await readFile(join(source, actor)))
    await writeFile(
      join(dest, name + '.html'),
      live ? html.replace("connect-src 'none'", "connect-src 'self'") : html,
    )
  }
  if (hosted) await publish(hosted, dirname(entry), slopRuntime)
  if (liveApp) await publish(liveApp, join(dirname(entry), 'live'), true)
}
