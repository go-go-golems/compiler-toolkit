export const examples = [
  {
    name: 'Resonator',
    note: 'Change Feedback live. Delay changes the ring size and needs a fresh load.',
    code: `pulse.program("Resonator")
  .doc({
    summary: "Feed a delayed sample back into a ring.",
    equation: "y[n] = x[n] + g · y[n − D]"
  })
  .param("feedback", p => p
    .slider(-0.95, 0.95).default(0.72)
    .runtime().doc("Gain on each return."))
  .param("delay", p => p
    .choice([32, 64, 128, 256, 512])
    .default(128).unit("samples")
    .doc(d => d.title("Delay length")
      .computed("Resonance spacing", ctx =>
        (ctx.sampleRate / ctx.value).toFixed(1)
        + " Hz")))
  .state("ring", (s, {params}) => s
    .ringBuffer().length(params.delay))
  .process(({input, output, params, state}) => {
    const x = input.read()
    const old = state.ring.oldest()
    const echo = old.mul(params.feedback)
      .name("echo").doc("Scaled return")
    const y = x.add(echo)
    state.ring.push(y)
    output.write(y)
  })`,
  },
  {
    name: 'Gain',
    note: 'A single live multiplier. Edit its range, then compile.',
    code: `pulse.program("Gain")
  .param("level", p => p.slider(0, 2)
    .default(0.7).unit("×"))
  .process(({input, output, params}) => {
    const x = input.read()
    output.write(x.mul(params.level))
  })`,
  },
  {
    name: 'Two poles',
    note: 'One definition, two instances. Inspect their separate memories.',
    code: `const smooth = pulse.component("smooth")
  .input("x", "f32").output("y", "f32")
  .param("alpha", p => p.slider(0.01, 1)
    .default(0.22).scale("log"))
  .state("last", s => s.f32())
  .process(({input, state, params}) => {
    const y = state.last.read()
      .mix(input.x, params.alpha)
    state.last.write(y)
    return {y}
  })

pulse.program("Two poles")
  .use("first", smooth)
  .use("second", smooth)
  .process(({components, input, output}) => {
    const a = components.first({x: input.read()})
    const b = components.second({x: a.y})
    output.write(b.y)
  })`,
  },
  {
    name: 'Gate',
    note: 'A symbolic branch. Compare control flow and measured block counts.',
    code: `pulse.program("Gate")
  .param("threshold", p => p
    .slider(0, 0.5).default(0.08))
  .process(({input, output, params, flow}) => {
    const x = input.read()
    const t = params.threshold
    const y = flow.if(x.mul(x).lt(t.mul(t)))
      .then(() => x.mul(0.1))
      .else(() => x)
      .result("f32")
    output.write(y)
  })`,
  },
  {
    name: 'Harmonic drive',
    note: 'A fragment extends the language with a documented method. Bench reads the last watched value.',
    code: `const math = pulse.fragment("math")
  .method("f32", "cube", m => m
    .signature("() → f32")
    .doc({summary: "Third power of a sample."})
    .implement(function () {
      return this.mul(this).mul(this)
    }))

pulse.program("Drive").with(math)
  .param("drive", p => p.slider(0, 2).default(1))
  .process(({input, output, params}) => {
    const x = input.read().mul(params.drive)
    const y = x.sub(x.cube().div(3))
    output.write(y.name("shaped").watch())
  })`,
  },
  {
    name: 'Sequenced bass',
    note: 'Change the notes, wave or decay. The voice renders into the same transport as WAV files.',
    code: `pulse.source("Bass")
  .sequence(s => s.division("1/8")
    .notes(["C2","G2",null,"C3",
      "Eb2","G2","Bb2","G2"])
    .velocity([1,.6,0,.8,1,.4,.7,.4]))
  .voice(({note, synth}) =>
    synth.saw(note.hz).mul(synth.decay(2)))

pulse.program("Bass filter")
  .param("tone", p => p.slider(0.01, 1)
    .default(0.18).smooth({milliseconds: 10}))
  .state("last", s => s.f32())
  .process(({input, output, params, state}) => {
    const y = state.last.read()
      .mix(input.read(), params.tone)
    state.last.write(y)
    output.write(y)
  })`,
  },
  {
    name: 'Block energy',
    note: 'Compute a mean square with an accumulator, then write a whole block.',
    code: `pulse.program("Block energy")
  .block(({input, output, repeat, f32}) => {
    const sum = repeat(128).initial(f32(0))
      .body(({index, acc}) => {
        const x = input.read(index)
        return acc.add(x.mul(x))
      })
    const energy = sum.div(128)
    repeat(128).each(({index}) => {
      output.write(index, energy)
    })
  })`,
  },
  {
    name: 'Patch / edge',
    note: 'A differentiator followed by a level stage. Open Graph → Patch to visit each component.',
    code: `const edge = pulse.component("Difference")
  .input("x").output("y")
  .state("last", s => s.f32())
  .process(({input, state}) => {
    const y = input.x.sub(state.last.read())
    state.last.write(input.x)
    return {y}
  })

const level = pulse.component("Level")
  .input("x").output("y")
  .param("gain", p => p.slider(0, 5).default(2))
  .process(({input, params}) => ({
    y: input.x.mul(params.gain)
  }))

pulse.project("Edge")
  .processor("edge", edge)
  .processor("amp", level)
  .patch(({sources, processors, output}) => {
    sources.input
      .connect(processors.edge)
      .connect(processors.amp)
      .connect(output)
  })`,
  },
]
