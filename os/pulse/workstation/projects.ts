import { rememberBuild } from './trace-service'
import { examples, exampleFiles } from './apps/examples'
import { viewExamples } from './apps/views'
import {
  author,
  broker,
  checkPackage,
  expose,
  projectFiles,
  service,
  size,
} from './runtime'
import { installed, record } from './files'
import { packageBytes } from './sdk'
import { requireThat as check } from '../os/kernel'

const templates = {
  ...examples,
  'Counter · View IR': viewExamples.Counter,
  'Inventory · View IR': viewExamples.Inventory,
  'Synth Studio · View IR': viewExamples['Synth Studio'],
}
export function editable(bundle) {
  return {
    code: bundle.source ?? '',
    files: bundle.project ? projectFiles(bundle) : {},
  }
}

export function validProject(p) {
  return (
    typeof p?.code === 'string' &&
    p.files &&
    typeof p.files === 'object' &&
    !Array.isArray(p.files) &&
    Object.entries(p.files).every(
      ([name, text]) =>
        typeof text === 'string' &&
        name.split('/').every((part) => part && part !== '.' && part !== '..'),
    ) &&
    size(p) <= packageBytes
  )
}
export function registerBuilder(review) {
  async function candidate(bundle, install, ctx) {
    const checked = await checkPackage(bundle)
    const server = checked.manifest.service
    if (!install && server)
      check(
        !broker.available('service:' + server.name),
        'Stop the running service in Processes before previewing it',
      )
    ctx.signal.throwIfAborted()
    return review(checked, install, ctx)
  }
  service('builder', {
    list: () => [
      ...Object.keys(templates),
      ...installed().map((b) => 'Installed · ' + b.manifest.id),
    ],
    project: ({ name }) => {
      if (Object.hasOwn(templates, name))
        return { code: templates[name], files: exampleFiles[name] ?? {} }
      const bundle = installed().find(
        (b) => 'Installed · ' + b.manifest.id === name,
      )
      check(bundle, 'Unknown project')
      return editable(bundle)
    },
    build: async (project, ctx) => {
      check(validProject(project), 'Invalid or oversized project')
      try {
        const bundle = await author(project.code, project.files, ctx.signal)
        return {
          bundle,
          trace: rememberBuild(ctx, bundle, project.baseline === true),
        }
      } catch (e: any) {
        return { diagnostic: e.diagnostic ?? { message: e.message } }
      }
    },
    verify: async ({ bundle }) => ({
      bundle: await checkPackage(bundle),
      project: editable(bundle),
    }),
    preview: ({ bundle }, ctx) => candidate(bundle, false, ctx),
    install: ({ bundle }, ctx) => candidate(bundle, true, ctx),
    draft: ({ key, project }) => {
      check(
        typeof key === 'string' &&
          key.startsWith('project/') &&
          (!project || validProject(project)),
        'Invalid project draft',
      )
      return record(key, project ? { project } : undefined)
    },
  })
  expose('builder')
}
