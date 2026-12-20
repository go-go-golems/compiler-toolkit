import './review'
import {
  modulePlan,
  initializeImages,
  bindImages,
  executableKey,
  resolveMount,
} from './wasm'
import { artifact, identity, materialize } from '../ctk-js-wasm/artifact'
import { linkHosted } from '../ctk-js-wasm/session'
import { profileSession } from './profiling'
import { translateBuild } from './trace'
import { inspectFunction } from './trace'
import { builtTrace, rememberBuild } from './trace-service'
import { analyze } from './analysis'
import { presentations } from './apps/listings'
import { serviceClient } from './service-client'
import { renderScore } from './instrument'
import './files'
import { PatchSDK } from './sdk'
import {
  broker,
  componentSource,
  connect,
  verify,
  instance,
  size,
} from './runtime'
import { examples, exampleFiles } from './apps/examples'
import { compileComponent } from './jsx'
import { startProgram } from './ReactSession'
import { viewExamples } from './apps/views'
import { requireThat as assert } from '../os/kernel'
import { registerNavigation } from './navigation'
import { desktop } from './desktop'
import './workflow'
import { registerBuilder } from './projects'
import { registerSlop } from './slop'
import { registerAgent } from './agent'
import { codingProfile } from './coding'
import { registerWorkspace } from './archive'
// Register the real service contracts, without mounting a DOM in this check.
const unused = () => {
  throw Error('Unexpected window operation')
}
import { supervision } from './supervision'
supervision({
  windows: unused,
  active: new Map(),
  bundles: new Map(),
  release: unused,
  launch: unused,
})
registerSlop()
registerAgent({ code: codingProfile })
registerBuilder(unused)
registerWorkspace({
  theme: unused,
  toggle: unused,
  canClose: unused,
  restart: unused,
})
desktop({
  active: new Map(),
  apps: () => [],
  windows: () => [],
  resolve: unused,
  install: unused,
  allocate: unused,
  dispatch: unused,
  release: unused,
  inspect: unused,
  focusId: unused,
})
registerNavigation(
  () => [],
  () => {},
  () => {},
)
export async function checkReview() {
  await checkedServices
  const open = (title: string, rights: string[]) =>
    connect(title, [{ name: 'review', source: 'builtin:review', rights }])
  const writer = open('Draft', ['save', 'share', 'revoke', 'readers'])
  const reader = open('Proof', ['join', 'refresh'])
  const other = open('Proof', ['join', 'refresh'])
  const denied = async (call: () => Promise<unknown>, message: string) => {
    try { await call() } catch (e) {
      assert(String(e).includes(message), String(e))
      return
    }
    throw Error('Unexpected document access')
  }
  try {
    const { id } = await reader.send('review', 'join', {})
    await other.send('review', 'join', {})
    await writer.send('review', 'save', { text: 'old' })
    await writer.send('review', 'share', { id })
    await denied(() => other.send('review', 'refresh', { id }), 'No active share')
    await denied(() => reader.send('review', 'save', { text: 'bad' }), 'Permission denied')
    assert((await reader.send('review', 'refresh', {})).text === 'old', 'Wrong draft')
    await writer.send('review', 'save', { text: 'new' })
    assert((await reader.send('review', 'refresh', {})).revision === 2, 'Stale share')
    await writer.send('review', 'revoke', {})
    await denied(() => reader.send('review', 'refresh', {}), 'No active share')
    await writer.send('review', 'share', { id })
    writer.close()
    await denied(() => reader.send('review', 'refresh', {}), 'No active share')
    reader.close()
    assert(!broker.grants.some(g => g.owner.id === id), 'Reader retained grants')
  } finally {
    writer.close()
    reader.close()
    other.close()
  }
}

export async function checkExamples(compileHosted) {
  await checkReview()
  initializeImages('fixture')
  {
    let wait!: () => Promise<void>,
      ran = false
    const session = linkHosted(
      compileHosted(
        translateBuild(
          compileComponent(
            'async function wait(){await Promise.resolve(1);afterClose()} publish(wait)',
          ),
        ),
      ),
      {
        Promise,
        publish(fn) {
          wait = fn
        },
        afterClose() {
          ran = true
        },
      },
    )
    session.runtime.main()
    const pending = wait()
    session.close()
    await pending
    assert(!ran, 'Closed session re-entered application code')
  }
  // Reuse a live closure across profile start and stop. The unselected arm
  // and another instance of the same code must keep zero hits.
  {
    const wire = compileComponent(
      'function choose(n){return n ? n + 1 : n - 1} publish(choose)',
    )
    const original = translateBuild(wire)
    const image = compileHosted(original)
    let inspections = 0
    function launch() {
      let handler
      const wasm = linkHosted(image, {
        publish(f) {
          handler = f
        },
      })
      const profile = profileSession(wasm, () => {
        inspections++
        return original
      })
      wasm.runtime.main()
      return {
        run: handler as unknown as (n: number) => number,
        profile,
      }
    }
    const a = launch(),
      b = launch()
    let released = false
    a.profile.start(() => (released = true))
    assert(b.run(0) === -1 && a.run(1) === 2, 'Conditional result changed')
    assert(
      inspections === 0,
      'Execution or recording requested the compiler graph',
    )
    const trace = inspectFunction(wire, a.profile.original, { fn: 'choose' })
    const sites = a.profile.read('choose').sites!
    const hit = (operation: string) =>
      sites[
        trace.sites.find((s) =>
          trace.steps[0].snap.lines[s.line].text.includes(
            ' = ' + operation + ' ',
          ),
        )!.index
      ]
    assert(
      hit('add') === 1 && hit('sub') === 0 && !b.profile.read('choose').sites,
      'Branch or session counters mixed',
    )
    a.profile.stop()
    assert(
      released &&
        original === a.profile.original &&
        a.run(0) === -1 &&
        hit('sub') === 0,
      'Failed to detach recorder',
    )
  }
  for (const [name, code] of Object.entries(examples)) {
    let bundle
    new Function('PatchSDK', 'publish', 'files', code)(
      PatchSDK,
      (b) => (bundle = b),
      exampleFiles[name] ?? {},
    )
    const component = bundle.programs.find((p) => p.dialect === 'ctk-js/1')
    if (!component) continue
    component.wire = compileComponent(
      componentSource(component.wire),
      bundle.manifest.debug === true,
    )
    const pkg = verify(JSON.parse(JSON.stringify(bundle)))
    const executable = pkg.programs.find((p) => p.dialect === 'ctk-js/1')
    if (name === 'Terminal') {
      for (const [key, method] of [
        ['registry', 'install'],
        ['ui', 'mount'],
      ]) {
        const bad = structuredClone(pkg)
        bad.manifest.requires.find((r) => r.name === key).rights.push(method)
        let rejected = false
        try {
          verify(bad)
        } catch (e) {
          rejected = String(e).includes('Unknown service rights')
        }
        assert(rejected, 'Unexpected permission ' + key + '.' + method)
      }
    }
    const api = connect(name, pkg.manifest.requires)
    const image = compileHosted(translateBuild(executable.wire))
    const id = identity('fixture', executable.wire, pkg.manifest.debug === true)
    const record = artifact(id, image)
    if (name === 'Counter') {
      bindImages(pkg)
      const key = executableKey(executable.wire)
      const preview = structuredClone(pkg)
      bindImages(preview, 'preview')
      const copy = preview.programs.find((p) => p.name === executable.name)
      assert(
        executableKey(copy.wire) === key && key === id.key,
        'Equal code has different keys',
      )
      const replacement = structuredClone(pkg)
      const changed = replacement.programs.find(
        (p) => p.name === executable.name,
      )
      changed.wire = compileComponent('publish(function Other(){return null})')
      bindImages(replacement)
      assert(
        executableKey(changed.wire) !== key &&
          executableKey(executable.wire) === key,
        'Replacement lost window binding',
      )
      let denied = false
      try {
        await resolveMount(changed.wire, key, {} as any)
      } catch (e) {
        denied = String(e).includes('differs from bound window')
      }
      assert(denied, 'Accepted another window’s code')
      let corrupt = false
      try {
        await materialize(id, { ...record, descriptor: '{}' })
      } catch (e) {
        corrupt = String(e).includes('does not match')
      }
      assert(corrupt, 'Accepted altered host metadata')
    }
    const ready = {
      plan: modulePlan(executable.wire),
      ...(await materialize(id, record)),
      compileMs: 0,
    }
    const session = startProgram({
      ready,
      executable,
      bundle: pkg,
      input: null,
      api,
    })
    if (name === 'Counter' || name === 'Terminal') {
      const ctx = { owner: api.owner, request: api.owner.id } as any
      const build = rememberBuild(ctx, pkg, false)
      const data = structuredClone(
        builtTrace(
          { build, fn: name === 'Counter' ? 'onClick#2' : undefined },
          ctx,
        ),
      )
      assert(
        data.pass.counts.added === data.sites.length && data.pass.recorded,
        'Lost profile lineage',
      )
      assert(
        data.sites.some((s) => s.offset !== undefined),
        'Missing bytecode anchor',
      )
      let denied = false
      try {
        builtTrace({ build }, { ...ctx, owner: { ...api.owner } })
      } catch {
        denied = true
      }
      assert(denied, 'Trace belongs to another caller')
      if (name === 'Counter') {
        const updater = data.code.find((l) => l.closure)?.closure
        const trace = inspectFunction(
          executable.wire,
          session.profile.original,
          {
            fn: updater,
          },
        )
        assert(
          trace.steps[0].snap.lines.some(
            (l) => l.text.includes(' = add ') && l.lineage?.args.length === 2,
          ),
          'Missing add provenance',
        )
      }
    }
    const compiled = session.inspect()
    assert(
      compiled.calls.length === component.wire.functions.length,
      'Missing translated function',
    )
    const bytecode = presentations(executable)
    const ign = presentations(compiled.ign)
    assert(
      bytecode[0].lines.some((l) => l.text.includes('CreateClosure')),
      'Missing JS listing',
    )
    assert(ign.length === compiled.calls.length, 'Missing ign listing')
    for (const sections of [bytecode, ign]) {
      const ids = new Set(sections.map((s) => s.fn))
      for (const s of sections)
        for (const line of s.lines)
          if (line.closure)
            assert(ids.has(line.closure), 'Missing target ' + line.closure)
      if (name === 'Counter') {
        const handler = sections.find((s) => s.fn === 'onClick#2')!
        assert(
          handler.lines.some((l) => l.binding === 'setCount'),
          'Unnamed state setter',
        )
        const updater = handler.lines.find(
          (l) => !l.constant && l.closure,
        )?.closure
        assert(
          !!updater &&
            sections.some(
              (s) =>
                s.fn === updater &&
                s.lines.some((l) => /AddSmi| = add /.test(l.text)),
            ),
          'Wrong updater reference',
        )
      }
    }
    console.log(
      name,
      compiled.calls.length,
      'functions',
      size(component.wire),
      'wire bytes',
    )
    session.close()
    api.close()
  }
}
for (const [name, code] of Object.entries(viewExamples)) {
  let bundle: any
  new Function('PatchSDK', 'publish', code)(PatchSDK, (b) => {
    bundle = verify(b)
  })
  const report = analyze(bundle, bundle.models[0])
  const sections = presentations(bundle)
  assert(
    sections.length === bundle.programs.length,
    name + ' missing program listings',
  )
  if (name === 'Synth Studio') {
    const score = bundle.programs.find((p) => p.dialect === 'score/1')
    // 3840 ticks at 480 ticks per beat and 120 bpm lasts four seconds. MIDI 69 is A4.
    const notes = Array.from({ length: 16 }, (_, i) => ({
      id: i,
      midi: 69,
      on: i === 4,
    }))
    const audio = renderScore(score, { notes, wave: 'sine' }, 120)
    assert(
      audio.seconds === 4 &&
        audio.events.length === 1 &&
        audio.events[0].hz === 440 &&
        audio.events[0].start * audio.seconds === 1,
      'Independent A4 fixture mismatch',
    )
    const invalid = structuredClone(bundle)
    invalid.programs.find((p) => p.dialect === 'score/1').wire.code[0][2] = 17
    let refused = false
    try {
      verify(invalid)
    } catch (e) {
      refused = String(e).includes('Unproven score index')
    }
    assert(refused, 'Expected the repeat over 16 notes to fail its proof')
    const input = presentations({ score, bpm: 120 })
    assert(
      input.some(
        (s) =>
          s.path === '$.score' &&
          s.lines.some((l) => l.text.includes('score.emitNote')),
      ),
      'Missing nested score',
    )
    assert(
      input.some((s) => s.lines.some((l) => l.text.includes('$.bpm = 120'))),
      'Missing request data',
    )
  }
  if (name === 'Counter') {
    assert(
      report.graphs[1].nodes.map((n) => n.op).join(',') ===
        'read,constant,add,write',
      'Counter dependencies',
    )
    const invalid = structuredClone(bundle)
    invalid.programs.find(
      (p) => p.dialect === 'action/1',
    ).wire.code[0][2].args[1] = 'text'
    let message = ''
    try {
      analyze(invalid, invalid.models[0])
    } catch (e) {
      message = String(e)
    }
    assert(
      message.includes('add needs two numbers'),
      'CTK arithmetic diagnostic',
    )
    console.log('Counter graph and invalid arithmetic checked')
  }
  const api = connect(name, bundle.manifest.requires)
  const errors: string[] = []
  const a = instance(
    bundle,
    bundle.models[0],
    api,
    () => {},
    (e) => errors.push(e),
  )
  if (name === 'Counter') {
    a.turn('up')
    assert(a.env.state.count === 1, 'Counter failed')
  }
  if (name === 'Inventory') {
    a.turn('text', { value: 'Bass' })
    a.turn('add')
    assert(a.env.state.rows.length === 3, 'Add failed')
  }
  assert(!errors.length, errors.join(','))
  api.close()
}
const api = connect('check', [
  { name: 'echo', source: 'builtin:echo', rights: ['local'] },
])
const g = api.grant('echo', 'local')
const pending = api.send('echo', 'local', 42)
broker.revoke(g)
const checkedServices = pending.then(
  () => {
    throw Error('Revocation failed')
  },
  () => {
    assert(!broker.outstanding, 'Leaked request')
    api.close()
    console.log('Packages, dependency boundary and revocation passed')
    return checkServices()
  },
)
import { compileBrush } from './brush'
import { brush } from './sdk'
const kernel = brush
  .program('Test')
  .footprint({ maxRadius: 64 })
  .pixel(({ dx, dy, math }) =>
    math.rgba(1, 0, 0, math.max(0, math.sub(1, dx.mul(dx).add(dy.mul(dy))))),
  )
  .build()
const pixel: any = new WebAssembly.Instance(
  new WebAssembly.Module(compileBrush(kernel).slice()),
).exports.pixel
for (const x of [0, 0.5, 1, 2])
  assert(pixel(x, 0)[3] === Math.max(0, 1 - x * x), 'Brush mismatch')
console.log('Brush center, falloff, edge and exterior agree')
import { paintFrame, waveform } from './frame'
let segments = 0
paintFrame(
  {
    canvas: { width: 800, height: 126 },
    beginPath() {},
    moveTo() {},
    lineTo() {
      segments++
    },
    stroke() {},
  } as any,
  waveform,
  { samples: Array(128).fill(0) },
)
assert(segments === 127, 'Incomplete scope')

async function checkServices() {
  const grants = [
    {
      name: 'catalog',
      source: 'builtin:catalog',
      rights: ['describe', 'list'],
    },
    { name: 'synth', source: 'builtin:synth', rights: ['compile', 'simulate'] },
  ]
  const a = connect('score preview', grants)
  const b = connect('separate preview', grants)
  try {
    const os = serviceClient(a.send)
    const ui = (await os.service('ui')).describe()
    assert(
      !ui.granted.length && !ui.methods.some((m) => m.name === 'mount'),
      'Catalog disclosed a private method or granted rights',
    )
    const synth = await os.service('synth')
    assert(
      synth.describe().granted.join(',') === 'compile,simulate',
      'Catalog grant mismatch',
    )
    const build = await synth
      .program('score')
      .source('notes', [69])
      .use((d) => d.param('gain', (x) => x.slider(0, 1, 0.1, 0.5)))
      .doc((d) => ({ title: d.language }))
      .compile()
    assert(
      build.ok && build.doc.title === 'notes',
      'Metadata or score failed to compile',
    )
    build.ir().wire.code.length = 0
    const input = { bpm: 120, tone: 0.2 }
    const preview = await build.simulate(input)
    assert(preview.plan.events[0].hz === 440, 'Leaked mutable IR')
    const denied = await b
      .send('synth', 'simulate', { build: build.id, input })
      .then(
        () => false,
        () => true,
      )
    assert(denied, 'Reused another process build')
    broker.revoke(a.grant('synth', 'simulate'))
    assert(
      !(await os.service('synth')).describe().granted.length,
      'Catalog listed revoked rights',
    )
    console.log(
      'Discovery, score preview, private receipts and grant refresh passed',
    )
  } finally {
    a.close()
    b.close()
  }
}
