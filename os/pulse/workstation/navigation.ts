import { service, expose, delegate } from './runtime'
import { record, records } from './files'

export function registerNavigation(apps, open, download) {
  service('journal', {
    bookmarks: ({ items }) => {
      if (!items)
        return records().find((r) => r.key === 'bookmarks')?.items ?? []
      if (
        !Array.isArray(items) ||
        items.some(
          (m) => typeof m?.path !== 'string' || typeof m.base !== 'string',
        )
      )
        throw Error('Invalid bookmarks')
      return record('bookmarks', { items })
    },
    draft: ({ key, value }) => {
      if (!key.startsWith('draft/')) throw Error('Invalid draft')
      if (value === undefined) return record(key)
      const { name, text, mode } = value
      if (
        typeof name !== 'string' ||
        typeof text !== 'string' ||
        !['md', 'code'].includes(mode)
      )
        throw Error('Invalid draft')
      return record(key, { name, text, mode })
    },
  })
  service('hypertext', {
    async open({ path, base }, c) {
      const call = delegate(c)
      if (path === 'patch://help/start')
        return {
          text: '# PatchOS field guide\n\n[Welcome](patch://workspace/Documents/Welcome.md) · [Applications](patch://apps) · [Programs](patch://programs)\n\n## Create a visual note\n\nDraw in Paint and save Study.png. Open Markdown and insert the picture. Save your note and enter its address here.\n\n    patch://workspace/Documents/Note.md\n\n## Make an instrument\n\nOpen App Studio to edit the example packages. Build and review permissions before playing.',
        }
      if (path === 'patch://apps' || path === 'patch://programs')
        return {
          plain: true,
          text:
            path === 'patch://apps'
              ? apps()
                  .map((a) => a.title)
                  .join('\n')
              : apps()
                  .flatMap((a) => a.bundle?.programs ?? [])
                  .map((p) => p.name + ' · ' + p.dialect)
                  .join('\n'),
        }
      if (/^https?:\/\//i.test(path)) return { external: new URL(path).href }
      const file = await call('files', 'resolve', {
        base,
        path: decodeURIComponent(path.replace(/^patch:\/\/workspace\//, '/')),
      })
      if (file.mime.startsWith('image/')) return { image: file }
      const n = await call('files', 'readText', { id: file.id })
      return { text: n.text, plain: !n.name.endsWith('.md'), base: n.parent }
    },
  })

  service('launcher', {
    async tool({ title, input }) {
      if (!['IR Studio', 'App Studio', 'System Inspector'].includes(title))
        throw Error('Unknown tool')
      await open(title, input)
      return { title }
    },
    async open({ title, id, path, base }, c) {
      const call = delegate(c)
      if (title === 'Browser' && typeof path === 'string') {
        const folder = await call('files', 'resolve', { base, path: '' })
        if (folder.kind !== 'directory') throw Error('Select a directory')
        await open(title, { path, base: folder.id })
      } else {
        if (
          ![
            'Files',
            'Markdown',
            'Code Editor',
            'Image Viewer',
            'Paint',
            'Music Player',
            'Browser',
          ].includes(title)
        )
          throw Error('Unknown viewer')
        const file = await call('files', 'resolve', { base: id, path: '' })
        if (title === 'Files' && file.kind === 'directory') {
          await open(title, { id: file.id })
          return { title }
        }
        if (title === 'Files' || file.kind !== 'file')
          throw Error('Select a file')
        if (
          ['Image Viewer', 'Paint'].includes(title) &&
          !file.mime.startsWith('image/')
        )
          throw Error('Select an image')
        if (title === 'Music Player' && !file.mime.startsWith('audio/'))
          throw Error('Select an audio file')
        await open(
          title,
          title === 'Browser'
            ? { path: encodeURIComponent(file.name), base: file.parent }
            : file,
        )
      }
      return { title }
    },
    download({ name, data }) {
      if (
        typeof name !== 'string' ||
        !(data instanceof Blob || typeof data === 'string')
      )
        throw Error('Expected a filename and data')
      download(name, data)
      return { name }
    },
    async export({ id }, c) {
      const file = await delegate(c)('files', 'read', { id })
      if (file.kind !== 'file') throw Error('Select a file')
      download(file.name, file.blob)
      return { name: file.name }
    },
  })
  for (const service of ['hypertext', 'journal', 'launcher']) expose(service)
}
