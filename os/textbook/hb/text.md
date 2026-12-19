
Executable Textbook Handbook

  Executable Textbook Handbook method · Kiln design system · examples

  AutoLightDark

  IMethod
1What you are building2The pipeline, and what it cost3Inventory the subject4Mirror the sources and build dossiers5Plan by shared ideas, in dependency order6Write the style guide once7Brief each writer8The voice9The shape of a chapter10Figures are computed11Sketches are runnable ports12Check mechanically, then look13Read it as a newcomer, in order14Run the writers15Build, publish and archive16Make it agent-ready17What we would do differentlyIIKiln design system
PrinciplesColour tokensTypeSpace, rules and shapeCode coloursFigure vocabularyAtomsMoleculesOrganismsTemplatesComponent inventoryIIIExamples
A complete chapterSketch galleryFigures from the bookFigure labMarkdown playgroundProse clinicBriefs and messagesChecklists

    ContentsI · Method 1 What you are building 2 The pipeline, and what it cost 3 Inventory the subject 4 Mirror the sources and build dossiers 5 Plan by shared ideas, in dependency order 6 Write the style guide once 7 Brief each writer 8 The voice 9 The shape of a chapter 10 Figures are computed 11 Sketches are runnable ports 12 Check mechanically, then look 13 Read it as a newcomer, in order 14 Run the writers 15 Build, publish and archive 16 Make it agent-ready 17 What we would do differentlyII · Kiln design system Principles Colour tokens Type Space, rules and shape Code colours Figure vocabulary Atoms Molecules Organisms Templates Component inventoryIII · Examples A complete chapter Sketch gallery Figures from the book Figure lab Markdown playground Prose clinic Briefs and messages Checklists

  Handbook · method, design system and examples

# How to build an executable textbook

  An executable textbook explains a body of technique from first principles, with figures computed from the mathematics and a runnable sketch beside every idea. The method suits any subject in computer science or mathematics whose ideas can be computed: algorithms and data structures, numerical methods, geometry, probability, systems. This handbook is the method behind four books of different kinds: Uncommon Math, which explains the mathematics of the 195 demos at webdev.teknium.io, and Allocators, a textbook that teaches memory allocation in order, from a bump pointer to TLSF, slabs and per-core heaps; Modern Compiler Construction, whose first chapters showed why a newcomer read is mandatory; and Scroll-Linked Motion, which teaches scroll-driven explanation for the web and is built from its own subject, so that its main ideas are scroll-linked scenes. Part I is the method, in the order you run it. Part II is the Kiln design system the book and its reader are built from, layer by layer, with live specimens. Part III is worked examples: a complete chapter, a sketch gallery, a figure lab, a markdown playground with the chapter checker, a prose clinic and the briefs we used. The ledger below counts the Uncommon Math run.

    demos explained195

    chapters + appendices25+ 2

    numbered sections242

    computed figures168

    runnable sketches113

    prose, characters1.57M

    Try it · Exercise · Careful119· 69 · 63

    writer tokens, tool calls12.7M6030 calls

I
## Method
The seventeen steps from a request to a published, runnable book, in the order you run them. The numbers and files come from two runs: Uncommon Math, which explained a collection of 195 demos with 25 writers working in parallel, and Allocators, which taught one subject in order in 12 chapters, a preface and an appendix, written by a single agent. Where the kinds of book need different work, the step says so. Step 13, the newcomer read, comes from a third run, Modern Compiler Construction, where leaving it out was the costliest mistake; it is mandatory for every kind of book. A fourth run, Scroll-Linked Motion, taught one subject in ten chapters, a preface and four appendices, drafted two at a time by parallel writers, and showed where the method spent its effort for little return: numbers in the prose that taught nothing, checks run more often than their results could change a decision, and reviews that reported everything they saw. Steps 6, 8, 12 and 13 carry what it changed.

1
### What you are building
Four kinds of artifact, one data file, one reader, and three kinds of book.

An executable textbook has four kinds of content, and keeping them separate is what makes the rest of the method work.

A chapter is one markdown file in a small dialect: prose, math, code, tables and callouts. It is written for a reader who is capable but new to the topic, and it explains why before how.
A figure is an SVG drawing that lives inside its chapter's markdown, produced by a script that evaluates the real mathematics. Figures use a fixed vocabulary of classes, so one drawing renders correctly in light and dark themes.
A sketch is a self-contained JavaScript module that draws one technique on a canvas, with named parameters. The same file runs headless in node, which is how writers check it, and live in the reader, where readers change its parameters and edit its source.
A reference is an external thing the book explains or builds on: a demo, a library, a paper, a standard, a dataset. In Uncommon Math the references were the 195 demo cards on webdev.teknium.io, each assigned to exactly one chapter that owns its explanation. In Allocators they were the papers that introduced each method, from Knuth's boundary tags to TLSF, and the implementations that run them, such as dlmalloc and tlsf.c. The book links to references and never copies them.

A build step joins these into one JSON file, and a single-page reader renders that file: contents on the left, the chapter in the middle, the bench with sketches and demo cards on the right.

// dist/book.json, the one file the reader needs (shape, with one entry of each kind)
{
  title: "Uncommon Math",
  parts: [{ id: "III", title: "Image and colour", about: "…" }],
  chapters: [{ n: 11, slug: "11-dither", part: "III", title: "Quantization, dithering and halftone",
               about: "…", body: "# Quantization…\n\n## 11.1 …", sketches: ["11-dither/dither-lab", …], demos: ["dithercn-globe-hero", …] }],
  sketches: { "11-dither/dither-lab": { src: "exports.meta = {…}", title: "Dither lab", about: "…", chapter: "11" } },
  demos: { "dithercn-globe-hero": { lib: "dithercn", title: "Dithered globe hero", url: "https://webdev.teknium.io/d/…",
             primary: 11, chapters: ["11", "7", "10"], install: "npx shadcn@latest add …", links: [["https://dithercn.dev", "site"]] } },
}

The three kinds of link in a chapter mirror the three kinds of thing a reader can open. lab:demo?id=… opens a demo card on the bench, lab:sketch?id=… loads a sketch into the bench, and lab:book?ch=… jumps to another chapter. They are written as ordinary markdown links, so the source stays readable as plain text. A subject book uses the same demos map for its references, so a paper or an implementation opens on the bench like a demo card.

#### Three kinds of book

Before anything else, decide which kind of book this is. The kind decides what the inventory lists (step 3), what the plan must prove (step 5), which playgrounds to build (step 11) and how the book ends (step 14). Every request for an executable textbook is one of three kinds, or one main kind with a closing appendix borrowed from another.

explains a collectionteaches a subject in ordersurveys a field
exampleUncommon Math: the mathematics behind 195 web demosAllocators: memory allocation, from a bump pointer to TLSFthe approaches to one problem, such as nearest-neighbour search, compared on shared benchmarks
the request sounds like"explain these demos", "a study book on this library or codebase""a textbook on …", "teach … from first principles", "in pedagogical order""survey …", "the landscape of …", "which approach should I use for …"
inventory (step 3)one record per item in the collectionconcepts and methods, each with its original source and an implementationmethods, sources, benchmarks and datasets
the plan proves (step 5)every item is explained by exactly one chapterevery term is defined before it is usedevery method sits in exactly one branch of the taxonomy
chapter orderby shared idea, foundations firstby dependency: a chapter uses only what earlier chapters defineby taxonomy, foundations first
playgrounds (step 11)one per technique the items usea stepper per method, then races and scaling plotsraces and scaling plots on shared inputs
closing appendix (step 14)an atlas of the itemsthe methods side by sidethe comparison itself: tables and benchmark results

Allocators combines two: it teaches a subject in order and closes with an appendix that compares every allocator on the same traces, as a survey would. The main kind still decides the plan check.

A book built from its subject. Sometimes the medium is the subject. Scroll-Linked Motion teaches scroll-linked explanation, and its owner asked for the book itself to work that way, so its main unit of content is a scene rather than a sketch: a module whose figure is a pure function of scroll progress p, pinned on a stage while step cards scroll past, with a stills mode that shows every hold as a small multiple. The kind of book does not change (it teaches a subject in order), and neither does the method; the content types, the checker and the reader grow to fit the medium. Step 11 gives the scene contract and its checks. Decide this at the start, with the kind, because the reader is built before the first chapter is written.

Ask when the kind is not clear. A wrong guess costs the whole preparation phase, so do not guess. A request that names a collection to explain is the first kind; one that asks to learn or teach a subject is the second; one that asks to compare or map a field is the third. If the request fits none of these, or more than one, ask the person which kind they want before inventorying anything: one question, the three kinds as options, one line each on what the book will be. The message is in Briefs and messages; where the session has a multiple-choice question tool, use it. If nobody can answer, choose the second kind, which suits most requests for learning material, and say so at the top of the plan.

2
### The pipeline, and what it cost
Twelve stages; the middle one runs once per chapter, in parallel.

Inventoryinventory.json
Mirror + dossiersdossiers/<demo>/
Planplan.json
Style guide + briefsSTYLE.md, prompts/*.txt
Writers (parallel)chapters/NN.md + .json
Figuressvg inside the .md
Sketchessketches/NN/*.js
Checkscheck.js · run.js
Buildbook.json
Readeruncommon-math.html
Archivesbook · work · transcripts
Domain APIsAppendix B

each writer loops: write → check → look → fix → newcomer read, in order
Figure 2.1. The stages and the file each leaves on disk. Everything left of the writers is done once, by the coordinator, before any chapter is written; the writers' own loop (red) is where most of the time goes. The loop ends with the newcomer read of step 13, one chapter at a time in book order.
The stages split into three phases. Preparation (inventory, dossiers, plan, style guide, briefs) is done once by a coordinator and took about an hour of wall-clock time for 195 demos. Writing is one writer per chapter, running in parallel; each writer researches, computes figures, writes sketches and checks its own work. Assembly (build, reader, archives, the cross-chapter API appendix) is done once at the end. Between writing and assembly comes the newcomer read (step 13): each chapter, in book order, is read by a fresh agent that knows nothing of the subject, and is revised before the next chapter is read.

stagereadsleaves on diskdone by
Inventorythe site's index pagedata/inventory.json, one record per democoordinator
Mirror and dossiersevery demo page and its bundlesdossiers/<demo>/{meta.json, entry.js, shaders.glsl}coordinator
Planinventory, dossiersdata/plan.json: parts, chapters, primary and secondary demoscoordinator
Style guide and briefsplan, the house styleSTYLE.md, one brief per chaptercoordinator
Writingbrief, dossiers, library source, paperschapters/NN.md, NN.json, sketches/NN/*.jsone writer per chapter
Checksthe writer's own filesPNGs of every figure and sketch frameeach writer, in a loop
Newcomer readone chapter, and the chapters before it as already revisedreview/NN-newcomer.md, review/NN-notes.md, the revised chapter, new glossary entriesa fresh reviewer per chapter, then the writer; strictly in book order
Buildchapters, sketches, inventorydist/book.json, the reader pagecoordinator
Archiveseverythingbook, work and transcript zipscoordinator

17:00
18:00
19:00
20:00

1529k
2455k
3518k
4559k
5568k
6489k
7387k
8475k
9595k
10559k
11549k
12553k
13584k
14503k
15598k
16496k
17479k
18546k
19590k
20573k
21428k
22437k
23367k
24388k
25436k
19:15 budget message: no new research
18:42 first slot frees; wave 2 starts
wave 1: 20 writers launched togetherwave 2: started as slots freedlabels: tokens used
Figure 2.2. The writing run of Uncommon Math. Twenty writers started at 16:24, the concurrency limit; the last five started as slots freed. At 19:15 every writer was told to stop new research and finish with what it had, which is why the bars end within half an hour of that line. Labels give each writer's reported token use.
The writing phase dominated. Writers in the first wave ran between 2 h 18 min and 3 h 15 min; the five that started late, and so received the budget message early in their work, ran about an hour each. Together the 25 chapter writers reported 12.7 million tokens and 6,030 tool calls, an average of roughly 500 thousand tokens and 240 tool calls per chapter. A chapter's cost is set mostly by how much source it reads and how many times it renders and looks at its own figures, so the brief's research instructions are the main budget lever (step 13).

One writer runs the same stages in sequence. Allocators had no parallel writers: a single agent planned the book, wrote each chapter and checked it before starting the next, while the person read drafts as they landed and asked for changes. The preparation still pays for itself, because the plan and the style guide are what the writer rereads before each chapter, and the checks in step 12 do much of the work a second reader would do.

Pairs, with reviews in order. Scroll-Linked Motion (a preface, ten chapters and four appendices) ran the stages in a third shape. A pilot, the preface and Chapter 1, went through the whole loop first and was published, so that the person could correct the format before it was copied ten times; the reader app changed several times because of it. After that, chapters were drafted two at a time. Each chapter's newcomer read and technical review ran side by side, the writer revised once against both, the coordinator ran the release test, and each pair was published before the next began. Drafting in pairs keeps the reads in book order with little waiting: the next chapter is drafted while the last one is reviewed.

3
### Inventory the subject
One machine-readable record per thing the book must explain.

Start with a list you can count. A book that explains a collection needs to know exactly what is in the collection, so the first artifact is an inventory: one record per demo, with every field the site shows. The site's index page already carries everything, in a regular card structure, so a parser over the saved HTML is enough. Reading the rendered page by eye would have missed most of it: the site's header said 104 demos, but the page contained 195 cards in 20 sections.

// one record of data/inventory.json, produced by parsing each <article class="card"> on the index page
{
  "section": "dither", "section_title": "▦Dither, pixel & ASCII", "id": "dithercn-globe-hero",
  "lib": "dithercn", "title": "Dithered globe hero", "fw": "react", "tags": "canvas webgl shadcn",
  "demo": "/d/dither/demos/dithercn-globe-hero/", "hint": "drag the globe · hover the buttons",
  "tagline": "A Bayer dither engine plus examples, installed via the shadcn registry",
  "blurb": "dithercn draws every surface as ordered-dither cells tied to your shadcn theme tokens, …",
  "install": "npx shadcn@latest add https://dithercn.dev/r/dither-globe.json",
  "snippet": "<Aurora className=…/> <DitherGlobe … matrix=\"bayer4\" />",
  "links": [["https://dithercn.dev", "site ↗"]], "license": "MIT · vregistry (fetched 2026-10-22, shadcn 4.22.1)"
}

Three habits make the inventory trustworthy. Count from the source rather than from a summary: here the section headings each stated their own count (7, 10, 7, 17, …) and the parser's count had to match them. Keep every field, even the ones that look decorative, because writers later quote install lines and licences. Give every record a stable id, because every link in the book is written against it.

A subject or a survey has no index page to parse, so its inventory is built from sources: one record per concept or method, with the paper that introduced it, at least one implementation the writer can read, the terms it needs and the terms it defines. The habit of counting from the source still applies: check the list against an outside one, such as a survey paper's taxonomy or a standard textbook's table of contents, so that nothing a reader expects is missing. For memory allocation that outside list is Wilson, Johnstone, Neely and Boles's 1995 survey of dynamic storage allocation, plus the real-time allocators that came after it.

// one record of a subject inventory: a method, where it came from, code to read, and its place in the order
{
  "id": "tlsf", "name": "Two-level segregated fit",
  "needs": ["size class", "free-list bitmap", "find first set"], "defines": ["second-level index", "good fit"],
  "source": ["Masmano, Ripoll, Crespo and Real, ECRTS 2004"],
  "code": [["tlsf.c (Conte)", "https://github.com/mattconte/tlsf"]],
  "cost": "O(1) malloc and free; 2^J sub-bins per power of two"
}

Careful. A fetch tool that summarises pages for you will truncate long pages and paraphrase what it keeps. Save the raw HTML with a plain HTTP client and parse it yourself; then the inventory is a fact you can check, not a reading.

4
### Mirror the sources and build dossiers
Give every writer the code the demo actually runs.

A book about how things work must be written from what the code computes, and the card blurbs only say what the authors meant. So the second artifact is a mirror of every demo page with all the scripts it loads, followed by a dossier per demo: its inventory record, its own entry bundle, and every GLSL string found anywhere in its dependency graph.

The mirror is a breadth-first fetch: download each demo's index.html, collect the script and stylesheet paths it references, download those, then scan the downloaded scripts for relative import and new URL(…) paths and fetch whatever is missing, until a pass finds nothing new. For 195 demos that was 542 files and 49 MB, and two passes were enough.

Shaders are the richest single source, and they are easy to find: bundlers keep GLSL as template strings, and real shader source always contains void main(, gl_FragColor, fragColor =, a #version line or a precision qualifier. The dossier builder walks each demo's import graph and keeps every template string longer than 80 characters that matches one of those.

scriptdossier.py, the import walk and the shader filterlines 4–13Copy
def deps(path,seen):
    if path in seen or not os.path.exists(M+'/'+path): return
    seen.add(path)
    if not path.endswith('.js'): return
    s=open(M+'/'+path,encoding='utf-8',errors='replace').read()
    base=posixpath.dirname(path)
    for u in re.findall(r'''(?:from\s*|import\s*\(\s*|import\s*)["'](\.{1,2}/[^"']+\.(?:js|mjs))["']''',s):
        deps(posixpath.normpath(posixpath.join(base,u)),seen)
glsl_re=re.compile(r'`([^`]{80,}?)`',re.S)
def is_glsl(t): return bool(re.search(r'void\s+main\s*\(|gl_FragColor|fragColor\s*=|#version\s+\d|precision\s+(high|medium|low)p',t))

dossiers/paper-shaders-dithering/
  meta.json      the inventory record plus the list of bundle files this demo loads
  entry.js       the demo's own bundle (often minified; writers grep it, they do not read it whole)
  shaders.glsl   every GLSL string in the demo's import graph, each headed by the file it came from
  page.html      the demo page itself

76 of the 195 demos contain shader code. The dossiers are what let writers make claims like "Paper's dither thresholds are not centred, so every tone comes out slightly dark": the writer read the threshold expression in shaders.glsl and computed its mean. Writers still downloaded library packages from the npm registry to read unminified source, which the brief allows, but the dossier is always the first stop.

5
### Plan by shared ideas, in dependency order
In a collection, each item gets one owner chapter; in a subject, each term is defined before it is used.

A book that explains a collection starts from the way the collection is grouped, and usually has to regroup it. The site groups its demos by look: dither, retro OS, hand-drawn, React registries. A study book has to group them by the mathematics they share, because that is what a reader learns once and reuses. The Win98 bevels, augmented-ui's chamfered corners and Peel.js's page curl look unrelated, and all three are geometry computed by CSS. React Bits' dithered wave and the Paper dithering shader sit in different site sections and use the same Bayer threshold.

So the plan is a list of chapters by technique, each with a scope paragraph (what to cover), a list of primary demos (the chapter owns their explanation) and secondary demos (mention where relevant). The plan is code, and it ends with an assertion that every demo in the inventory is primary in exactly one chapter.

planplan.py, one chapter entrylines 40–46Copy
ch(4, "noise", "Noise and procedural fields", "II",
 "Value, gradient and simplex noise; fBm, turbulence, ridges; domain warping; cellular noise; flow fields.",
 """Building band-limited randomness: lattice value noise and its interpolation (smoothstep/quintic fade), Perlin gradient noise (gradient dot offsets, why gradients beat values), simplex noise (skewed simplex grid, fewer neighbours, radial kernels), 3D/4D noise for animation (time as a dimension), looping noise (sampling on a circle/torus), analytic derivatives; fractal sums: fBm (octaves, lacunarity, gain/persistence, spectral view 1/f^β), turbulence (|noise|), ridged multifractal; domain warping f(p + k·g(p)) as in Quilez, and its use in mesh gradients and marble (use-shader-fx); cellular/Worley noise (F1, F2, F2−F1) and Paper's Voronoi/NeuroNoise patterns; noise-displaced surfaces (ShaderGradient, Stripe-style Mesh Gradient: displacing a plane with noise and shading it with 3–4 colours); flow fields: angle = noise(x, y) · TAU, particles advected along it (p5 flow field), and why curl noise is divergence-free (forward reference to Chapter 6); film grain as noise (Paper GrainGradient). Read the GLSL in the Paper Shaders and React Bits backgrounds dossiers and explain their noise functions concretely.""",
 ["paper-shaders-gallery","paper-poster-generator","paper-loading-states","shadergradient-presets","mesh-gradient-silk","reactbits-backgrounds","p5-flow-field"],
 ["paper-shaders-dithering","use-shader-fx-fluid-marble","kampos-duotone-turbulence","vanta-effects-switcher","shader-park-sdf-sculpture","three-tsl-node-material","canvas-sketch-flow-print","p5-brush-watercolor","paper-pulsing-border","paper-god-rays-hero","reactbits-dither","ephemera-paper-desk","shaders-com-liquid-hero","blotter-liquid-materials"],
 ["Value vs Perlin vs simplex noise side by side, with octave slider (fBm)", "Domain-warped marble: f(p + 4·fbm(p + 4·fbm(p)))", "Noise flow field with particle trails", "Worley F1/F2 cellular noise"])

# the last lines of plan.py: the assignment must be a partition
prim = {}
for c in C:
    for d in c['primary']:
        assert d in ids, (c['slug'], d)                  # no typos
        assert d not in prim, (d, prim.get(d), c['slug'])  # no demo owned twice
        prim[d] = c['n']
missing = [d for d in ids if d not in prim]
assert not missing, missing                               # no demo left out

The resulting 25 chapters fall into eight parts: foundations (spaces, randomness, timing), fields and shapes, image and colour, light, dynamics, marks and type, sound, and machines and the page. Primary counts per chapter ranged from 1 (randomness, differential geometry, spheres) to 16 (CSS geometry). An uneven split is fine. Chapters with one primary demo go deep on foundations the others cite; chapters with sixteen spend a paragraph on each and lean on cross-references.

Two smaller decisions matter. Order the chapters so that each depends only on earlier ones where possible, and write that order into the scope paragraphs as cross-references ("why curl noise is divergence-free, forward reference to Chapter 6"). And give every chapter three or four sketch ideas, concrete enough to start from, because a writer who must invent its examples from nothing spends its budget deciding instead of building.

A book that teaches a subject has no items to partition. What it must get right is order, so its plan is a prerequisite graph: each chapter lists the terms it needs and the terms it defines, and the plan script proves that no chapter needs a term defined later. The same rule, applied inside chapters, is a checker rule (step 12): the first use of each term in the book's glossary comes at or after the paragraph that defines it in bold.

// the last lines of plan.js for a subject book: every term is defined once, before any chapter needs it
const definedIn = new Map(), at = (n) => chapters.findIndex((c) => c.n === n);
for (const c of chapters) for (const t of c.defines) {
  assert(!definedIn.has(t), `${t} is defined in two chapters`);
  definedIn.set(t, c.n);
}
for (const c of chapters) for (const t of c.needs) {
  assert(definedIn.has(t), `${c.slug} needs ${t}, which no chapter defines`);
  assert(at(definedIn.get(t)) < at(c.n), `${c.slug} needs ${t} from a later chapter`);
}

Plan the reader's mathematics the same way. Beside its terms, each chapter lists the mathematics it needs, and the plan checks that list against the reader profile: what the reader brings, plus what earlier chapters teach. Scroll-Linked Motion planned quaternions, perspective and matrix products into its third chapter, for a front-end developer with school algebra; the newcomer read found all three assumed, and they moved to the chapter on three dimensions after they had been drafted. One line in the plan would have caught it.

Allocators' order follows from such a graph. Free lists need block headers; placement policies need free lists; size classes and bitmaps need placement; TLSF needs both size classes and bitmaps; worst-case bounds need every allocator before them. Its preface, How to read this book, defines the pictures and instruments every later chapter uses: the heap map, a trace, the bench and the allocator interface every sketch implements. Give every subject book such a chapter, so that no later chapter has to stop and explain its own figures.

A survey partitions its methods into a taxonomy instead, with the same kind of assertion as the demos above: every method in exactly one branch. For a subject or a survey, plan the playgrounds by kind (step 11): a stepper for each method, and the races and scaling plots that compare them.

6
### Write the style guide once
Every writer reads the same rules; the rules are checkable where possible.

A book written by twenty-five writers in parallel reads as one book only if they share one specification. The style guide is that specification, and it has ten parts. Each part answers a question a writer would otherwise answer differently.

partanswers
Files and placesWhere do I read, where do I write, and what must I not touch?
Research procedureIn what order do I look at dossiers, package source and papers, and what may I cite?
VoiceHow does a paragraph in this book sound? (Section 8 below.)
The markdown dialectExactly which constructs exist, and how are they written?
FiguresWhat may an SVG contain, which classes give it colour, and how do I check it?
Chapter shapeWhich sections, in which order, and how long?
SourcesWhich original source and which implementation does each named method link, and where?
Cost modelWhat does the book count, and how does every implementation count it?
Sketches, sidecar, doneWhat is the code contract, and what must be true before I stop?
Book conventionsWhich values, sign conventions and words does every chapter share, and where is each defined?

Write the guide in the voice it asks for, and include exemplars from a book the reader already trusts: here, a figure and a passage from the user's own workbench book, Kickflips from First Principles. Exemplars settle questions of tone faster than rules. Make every rule that can be checked mechanical, and say which tool checks it. "Every figure is followed by a caption starting Figure N.k." is a rule a checker enforces; "explain why before how" is one only a reader can judge, so it gets an example instead.

The conventions table is the part that grows. It gives one value for everything chapters share: reference window sizes, thresholds such as a minimum hold, the sign of a rotation, the names of shared files, and the words already taken. Writers read it first, and the brief tells them never to introduce a second value. In Scroll-Linked Motion the newcomer reads of the first chapters found missing basics; from Chapter 4 on, most medium findings were disagreements between chapters: three sign conventions for one turn, four phone sizes, two minimum holds, and "ghosting" beside the glossary's "ghost". Each became a row, and the checker now warns when a new bold term is built on an existing glossary word.

guideSTYLE.md, the definition of donelines 217–222Copy
## Done means

- `node harness/check.js chapters/<NN-slug>.md --figs` exits 0, and you have looked at every figure PNG.
- Every sketch runs and you have looked at its output.
- Every primary demo is discussed concretely; every formula was checked numerically.
- Your final reply to the coordinator is short: section list, figure and sketch counts, anything you are unsure of.

Two rules belong in every guide, whatever the subject: sources are linked where a method is first named (step 8), and the numbers a reader reasons with are asserted by a script that reruns on every build and reads nothing of the toolchain (step 12). The definition of done we would use next time adds them, along with the static figure for every animated sketch (step 10) and the quick tier of the browser test (step 12).

guideSTYLE.md, the definition of done for the next runCopy
## Done means

- `node harness/check.js chapters/<NN-slug>.md --figs` exits 0, and you have looked at every figure PNG.
- `node checks/<NN-slug>.js` exits 0: the numbers a reader reasons with (results of formulas, measured values, figures from a source) are asserted against the code that produced them, and the check reads no toolchain file.
- `node harness/shoot.mjs <N>` (the quick tier: desk and phone) reports 0 problems, run once per finished pass; the full tier is the coordinator's, at release.
- Every sketch runs and you have looked at its output; every sketch that animates has a static figure of its whole run.
- Every named method links its original source and one implementation at first use.
- Every reference is discussed concretely; every formula was checked numerically.
- Your final reply is short: section list, figure and sketch counts, anything you are unsure of.

7
### Brief each writer
Generated from the plan, so every brief has the same shape.

A brief is the writer's whole world: it knows only what the brief and the files it points to contain. Generate briefs from the plan rather than writing them by hand, so that every writer gets the same structure and nothing is forgotten in the twenty-third copy. Each brief has eight parts: what the book is; an instruction to read the style guide first; the chapter's title, scope and primary and secondary demos (with library names, so the writer knows what to look for); the sketch ideas; the full table of contents for cross-references; the exact output paths; the definition of done, restated; and the lessons so far, a short list that grows whenever a review finds something the next writer should know.

briefprompts/11-dither.txt, the brief for Chapter 11 as sentCopy
You are writing Chapter 11, "Quantization, dithering and halftone" (slug 11-dither), of the study book *Uncommon Math*: the mathematics, algorithms and techniques behind the 195 demos at https://webdev.teknium.io, written in the dialect and voice of the user's workbench book so it can load into the same reader with runnable sketches.

First read /home/claude/uncommon-math/STYLE.md completely and follow it exactly. It gives the file locations (plan, inventory, per-demo dossiers with the real shader and demo code), the research procedure, the voice (Norvig style, no analogies, real numbers), the markdown dialect, the SVG figure vocabulary, the sketch contract, and the definition of done.

Your chapter: 11. Quantization, dithering and halftone — Thresholds and quantization error, ordered (Bayer) dithering, blue noise, error diffusion, palette reduction, pixelation, AM halftone screens and CMYK.

Scope (cover what the primary demos actually use in depth; treat the rest briefly):
Quantization: mapping a continuous value to a few levels and the visible banding/contouring that results; why adding structured noise before thresholding trades banding for texture; ordered dithering: threshold maps, the recursive Bayer construction, normalization ((M + 0.5)/n²), multi-level ordered dithering, dithering in a palette (nearest colour after adding threshold offset), dithering in linear vs sRGB; random (white-noise) dither and its clumping; blue-noise dither (void-and-cluster textures) and why its spectrum looks better; error diffusion: Floyd–Steinberg weights (7,3,5,1)/16, serpentine scanning, Atkinson (Mac, loses 1/4 of error on purpose), Jarvis–Judice–Ninke, Stucki; why error diffusion is sequential and hard on GPUs (and how shaders fake it); palette quantization (median cut, k-means / Lloyd in colour space, nearest-colour in Oklab); pixelation (sample per cell; Shader Lab, postprocessing PixelationEffect), posterize; halftone: AM screening with dot shapes (round, square, line), screen frequency and angle, rotated grids, CMYK screens at 15°/75°/0°/45° and moiré, GCR/UCR in CMYK separation, Paper HalftoneDots/HalftoneCmyk, postprocessing DotScreen, glfx; line and crosshatch screens (React Bits Dither modes); dithering UI and charts at device-pixel grain (dithercn dashboard: snapping to whole cells, keeping data accessible); 1-bit desktops (System 6 patterns, Decker).

Primary demos (each must be discussed concretely, grounded in its dossier/source):
  - dithercn-globe-hero — dithercn: Dithered globe hero
  - dithercn-dashboard — dithercn: Dithered ops dashboard
  - paper-shaders-dithering — Paper Shaders: Live dithering shader
  - shader-lab-dither-crt — Shader Lab (basement.studio): Dither, CRT, ASCII, halftone stacks
  - reactbits-dither — React Bits: Dithered GPU wave field

Secondary demos (mention where relevant): paper-image-filters, postprocessing-pixel-ascii, glfx-swirl-lens, mac-system6, decker-hypercard-deck, drawille-braille, ascii-magic-art-gallery, shaders-com-glass-lens, reactbits-retro-terminal, 8bitcn-battle-screen, nes-8bit, excalibur-crt-platformer

Sketch ideas (adapt freely; 3–5 sketches):
  - Threshold vs Bayer 2/4/8 vs blue-noise-like vs Floyd–Steinberg vs Atkinson on the same gradient image
  - Multi-level ordered dither into a 4-colour palette
  - CMYK halftone: four rotated screens composited, with angle sliders to provoke moiré
  - Error diffusion step by step on an 8×8 patch (error table trace)

Table of contents of the whole book, for cross-references with [Chapter N](lab:book?ch=N) instead of re-deriving other chapters' material:
  1. Spaces, transforms and projection (01-spaces)
  2. Randomness, hashing and seeded determinism (02-randomness)
  3. Interpolation, easing and timing (03-easing)
  4. Noise and procedural fields (04-noise)
  5. Signed distance fields and raymarching (05-sdf)
  6. Differential geometry: curves, surfaces and vector fields (06-diffgeo)
  7. Spheres and globes (07-spheres)
  8. Computational geometry: Voronoi, Delaunay, polygons and booleans (08-compgeom)
  9. Curves: Bézier, splines and glyph outlines (09-curves)
  10. Colour, blending and palettes (10-color)
  11. Quantization, dithering and halftone (11-dither)
  12. Text-mode graphics: ASCII, braille and character grids (12-textmode)
  13. Image filters, post-processing and transitions (13-filters)
  14. CRT, phosphor and display simulation (14-crt)
  15. Shading and materials (15-shading)
  16. Optics: refraction, interference and volumetric light (16-optics)
  17. Springs, inertia and physical UI (17-springs)
  18. Particles, rigid bodies and agents (18-particles)
  19. Fluids, waves and feedback loops (19-fluids)
  20. Strokes, ink and hand-drawn rendering (20-strokes)
  21. Text layout and typesetting (21-typesetting)
  22. Sound synthesis and sequencing (22-synthesis)
  23. Audio analysis, metering and audio-visuals (23-analysis)
  24. Discrete machines: automata, emulators and codes (24-machines)
  25. CSS as a geometry engine (25-css)

Write to /home/claude/uncommon-math/chapters/11-dither.md, /home/claude/uncommon-math/chapters/11-dither.json and /home/claude/uncommon-math/sketches/11-dither/. Use /tmp/claude-0/-home-claude/3c3bfe60-ad78-575b-85a7-aeb488dbbaca/scratchpad/work/11-dither/ for downloads and figure-generator scripts. Do not touch other chapters' files.

Work until done means done: check.js exits 0 with --figs and you have looked at every figure PNG; every sketch runs and you have looked at its output; every formula was verified numerically. Then reply with a short summary (sections, figure count, sketches, anything uncertain).

The message that starts a writer is two sentences: read your brief at this path, then read the style guide, and carry out the brief to its definition of done. Keeping the brief in a file, not in the launch message, means it can be re-read after a restart, edited for the next run, and archived with the book.

A brief for a subject book replaces the demo lists with the chapter's place in the prerequisite graph: the terms it needs, with the chapter that defines each; the terms and methods it introduces, each with its original source; which methods get a section in full (step 9); the cost model; and the playgrounds to build, by kind. The template is in Briefs and messages. With a single writer, write the briefs anyway. They are the plan the writer rereads before each chapter, and the record of what each chapter promised.

Contracts between parallel writers. When two chapters drafted at the same time share an artifact, their briefs name its owner and its format, and the other chapter's check fails if its copy drifts. In Scroll-Linked Motion, Chapter 4 owned the running project's script as a data file and Chapter 5's poster followed its beat order; when Chapter 4's revision changed one card, Chapter 5's check reported it on its first run. A running project that every chapter extends needs the same care: brief each writer to start from the previous chapter's finished version, or to add only its own section to a copy and leave the assembly to the last chapter. The one time two writers each rebuilt the same part, one of them had to do it again.

8
### The voice
Foundation first, why before how, concrete examples, numbers only where they teach, no analogies.

The book is written in the style of Peter Norvig's technical writing, as the user's own textbook skill defines it, and the same rules go to every writer. Six of them carry most of the weight.

Foundation first. Before a technique, list the terms it depends on and define them in dependency order. Then make the idea concrete with its equation, the code that implements it, and one small example the reader can run, followed from input through intermediate values to output. A chapter on springs defines the natural frequency and the damping ratio before it compares the three parameter sets libraries use, and then lets the reader drive one spring, stiffness 320, damping 14, mass 0.8, through all three in a sketch.

Why before how. Every technique answers a question: what problem does it solve, what would break without it, what do people get wrong about it? The answer goes before the code. A reader who knows why can extend a pattern; one who only knows how can copy it.

Concrete means equations, code and working examples. Real parameter names, real output, and an example the reader can watch or change. A number goes into the prose only when it teaches something the equation does not show by itself: "A 4 × 4 Bayer matrix lights exactly kk of 16 cells for a grey of k/16k/16" teaches; "Bayer matrices distribute pixels evenly" does not. The other numbers that teach are a threshold the reader must respect, a comparison that changes a decision, a result that surprises, and one sanity check the reader can repeat. One worked number per idea is plenty, and a value that a figure, a readout or a demo already shows is not repeated in the prose. Every number that remains comes from a script the writer ran. Scroll-Linked Motion applied the older form of this rule, "real values", literally: its first chapters carried a number every 15 to 30 words, most of them examples evaluated for their own sake, with arithmetic strung through sentences ("3000 − 800 = 2200 px, which is 2.75 screens"). Its owner asked for equations, code and working examples instead; under this rule the later chapters halved the density, and the strung-through arithmetic disappeared.

No analogies. Explain systems in their own terms: definitions, equations, code, traces, diagrams. Analogies hide the details that matter and break exactly where precision is needed.

No filler. No preamble, no hedges, no "it is worth noting", no "of course". Every bullet is a complete sentence that could stand alone. The reader is capable.

Sources where they are used. The first time a chapter names a method, a theorem or a result, it links the original source, with authors and year, and one implementation or textbook treatment the reader can open. A claim about what a library does links the file that does it. Further reading collects the sources at the end, but a reader should not have to leave the paragraph to learn who introduced an idea and where to check it. The person who commissioned Allocators had to ask for this separately; it is now a rule.

Before · opening a chapter
In the ever-evolving world of web graphics, dithering has become an increasingly popular technique. In this chapter, we will explore the fascinating history and mathematics of dithering, delving into ordered dithering, error diffusion, and much more.

After
A display that can show only a few levels of grey turns a smooth gradient into bands. Dithering trades those bands for texture by adding a pattern before the threshold. This chapter derives the two families every demo here uses, ordered thresholds and error diffusion, and measures what each one costs.

The rewrite starts with the problem, names the mechanism in one sentence, and says what the reader will be able to do. More pairs are in the prose clinic.

The writing skill. Every writer loads the textbook-authoring skill before drafting, and the first lines of its brief (step 7) must say so, together with the rule that no chapter ships before its newcomer read (step 13). The skill states the voice this step describes, the shape of a chapter in step 9, and the procedure for a whole-document second pass. That procedure comes in three parts. Finish a complete draft. Note comprehension gaps separately from technical corrections before revising. Then reconcile examples, prose and figures across the whole chapter. Its last line matters most: an author's reread does not count as independent reader testing. Step 13 supplies that reader. The skill is reproduced below as it is installed, so a writer without it can copy it. Its examples come from Systemlab, the project it was first written for, and its research guidance points to the design-guide writing section of the ticket-research-docmgr-remarkable skill.

skilltextbook-authoring/SKILL.mdCopy
---
name: textbook-authoring
description: Author high-quality interactive textbooks in Peter Norvig style. Use when writing or rewriting Systemlab chapters, creating educational documentation for evtstream, or any task that requires explaining technical concepts through foundational prose, concrete examples, pseudocode, diagrams, and structured learning materials. Define the skill's tone, structure, and patterns before drafting.
---

# Textbook Authoring

## Purpose

This skill guides the creation of high-quality technical textbooks in Peter Norvig style. It helps authors write educational material that:

- Builds foundational understanding before diving into implementation
- Explains **why** things are, not just **what** they are or **how** to do them
- Uses concrete examples, pseudocode, and diagrams to ground abstract concepts
- Balances prose paragraphs with bullet points for rhythm and emphasis
- Creates interactive learning experiences that connect teaching text to working code

## Research and whole-document revision

For technical design guides, use the generic design-guide writing guidance (the **Design-guide writing guidance** section of the `ticket-research-docmgr-remarkable` skill) for research, drafting and a second reading pass. It is the shared baseline for newcomer explanations; apply only the questions relevant to the document.

Explain a local term's purpose at its first consequential use. Show a small concrete instance when relationships would otherwise require guessing, and explain what the reader should notice. Maintain that explanatory thread through the middle and ending. Prioritize understanding over exhaustive checklists; remove repeated rationale and details that do not help the reader.

Finish a complete draft, then reread it as the reader's only explanation. Note specific comprehension gaps before revising; distinguish them from technical corrections. After revision, reconcile the examples, prose, diagrams, decisions and implementation steps across the whole document. This is part of the second pass, not a mandatory third draft. Preserve draft and review artifacts only when requested. An author's reread does not constitute independent reader testing.

## The Peter Norvig Style

### Core Characteristics

**Foundational first.** Start with the conceptual foundation. Help the reader understand why a design decision was made before showing them how it was implemented. A reader who understands why can extend the pattern; a reader who only knows how copies it.

Make this concrete before drafting the opening:

1. List the unfamiliar concepts its explanations depend on, and introduce them in dependency order.
2. Define each essential term before using it in a design claim. Do not compress several unexplained terms into one sentence and defer their meaning to a later glossary.
3. Follow one small representative example through input, relevant intermediate/result data and observable output. Label sketches or proposed formats honestly rather than presenting them as current implementation.
4. Use diagrams to explain relationships or sequences, with labels already introduced in the prose. Address the likely misunderstanding explicitly.
5. Read the introduction independently of the detailed chapters: can a new reader explain the main concept and overall architecture? Fix unexplained terms or missing connections before expanding reference material.

Keep this orientation concise and proportional to the topic. It does not require a fixed template, an exhaustive glossary, or moving every implementation detail to the front.

**Prose paragraphs that develop ideas.** Write in complete paragraphs that develop a thought fully. Each paragraph should advance the argument or explanation. Avoid short, declarative sentences that feel like bullet points in disguise.

**Concrete over abstract.** Whenever possible, show real code, real output, real trace lines. Abstract descriptions of patterns are useful, but they land better when grounded in something the reader can see and run.

**No analogies.** Explain technical systems directly in their own terms. Do not use metaphors such as kitchens, traffic cops, rooms, doors, trains, factories, or other story-like comparisons. If a concept is difficult, clarify it with precise definitions, state diagrams, sequence diagrams, code, and concrete traces instead.

**Breaks in the rhythm.** Use code blocks, tables, diagrams, and bullet points strategically to break up long passages of prose. These aren't decorations—they are part of the argument. A table comparing two approaches does work that prose cannot.

**The reader is capable.** Do not talk down to the reader. Assume they are intelligent and can follow complex ideas if presented clearly. Do not qualify every statement with "of course" or "clearly" or "it goes without saying." Let the ideas speak.

### What Good Writing Looks Like

**Example: "1. The Command Path"** (from Systemlab Phase 1)

> When you click **Submit** on the Phase 1 page, a series of things happen in sequence. Understanding that sequence—not just what occurs, but why each step exists and how it connects to the next—is the purpose of this chapter. The goal is not to make you memorize an API, but to help you see the architecture as a coherent system of responsibilities, each playing a specific role.
>
> The entry point is the `Hub`. It sits at the center of the framework, and its job is deceptively simple: receive a command, find the right handler, give the handler what it needs, and let the rest unfold. The `Hub` does not know what commands do. It does not format output. It does not decide what state should look like. It routes. Everything else flows from that decision.

Notice:
- First sentence sets up the sequence and why it matters
- Second sentence states the goal (not memorizing, but understanding)
- Third paragraph introduces the Hub with concrete role description
- Final sentence is short and punchy: "It routes. Everything else flows from that decision."

**Example: Explaining a design decision**

> Why does the handler receive a publisher rather than returning a result? This is the most important design decision in the framework, and it pays to sit with it for a moment. If the handler returned a final value—say, a `UIState` or a `ChatMessage`—then the framework would have to know what to do with that value. It would have to route it somewhere, decide how to transform it, decide whether to store it. That knowledge would live in the handler, or in the framework, or in both in ways that would be hard to untangle. Instead, the handler describes what happened by publishing events. The framework then asks: what should happen next? The answer lives in the projections, not in the handler.

Notice:
- Question is posed directly ("Why does the handler...")
- "It pays to sit with it for a moment" acknowledges the reader needs time to absorb
- Concrete example of what would happen with the alternative approach
- Final sentence delivers the insight with no hedging

**Example: Bullet points that add value**

> The key points to internalize:
>
> - One command produces multiple events. This is intentional. Real work rarely has a single outcome; it has a beginning, intermediate states, and an end.
> - Events are published, not returned. The handler does not wait for projections to run; it simply describes what happened and returns. The framework handles the rest.
> - Events are canonical. They describe backend state, not frontend state. The distinction matters because it means the same event stream can be consumed by multiple projections, each deriving a different view.

Notice:
- Each bullet is a complete thought in a full sentence
- The first bullet explains the pattern and the rationale ("This is intentional. Real work rarely...")
- The second bullet contrasts "published" vs "returned"
- The third bullet defines a term ("canonical") and explains why the distinction matters

### What NOT to Write

**AI Slop Pattern 1: Wandering preamble**

> "In the ever-evolving landscape of modern software architecture, understanding the nuanced dynamics of event-driven systems has become increasingly paramount for engineering teams seeking to build resilient, scalable, and maintainable applications. In this comprehensive chapter, we will delve deep into the fundamental concepts that underpin..."

**Why it's bad:** The writer is buying time before getting to the point. The reader learns nothing in these sentences. Worse, it signals that the writer does not trust the material to be interesting on its own.

**Fix:** Start with the point. "Event-driven systems route work through handlers and publishers rather than returning values directly. This design choice shapes everything that follows."

---

**AI Slop Pattern 2: Hedged non-claims**

> "It is worth noting that somewhat interestingly, one might observe that this approach could potentially offer certain advantages in terms of flexibility and extensibility, which may be particularly relevant in scenarios involving complex event processing requirements."

**Why it's bad:** The writer is afraid to make a statement. "One might observe" and "could potentially" and "may be particularly relevant" add no information while consuming words.

**Fix:** Be direct. "This approach offers flexibility and extensibility. The benefits matter most in complex event processing scenarios."

---

**AI Slop Pattern 3: Vague bullet lists**

> - Important concepts
> - Key takeaways
> - Things to remember
> - Useful patterns
> - Understanding fundamentals

**Why it's bad:** The bullets say nothing. The reader cannot act on "important concepts" without knowing what they are. These bullets exist to signal structure, not deliver content.

**Fix:** Every bullet should be a complete sentence that could stand alone. "Sessions are created lazily. If the `SessionId` has never been seen before, a fresh session is instantiated."

---

**AI Slop Pattern 4: Philosophical throat-clearing**

> "This is one of those patterns that, while appearing simple on the surface, contains within its design a profound elegance that reveals itself only to those who take the time to truly understand the underlying mechanics and their implications for system design."

**Why it's bad:** The writer is filling space. The sentence conveys no information. If the pattern is elegant, show it with code and diagrams, then let the reader decide.

**Fix:** "Sessions are created lazily. This is a deliberate choice: it means there is no separate 'create session' step that callers must remember to perform."

---

**AI Slop Pattern 5: Overused qualifiers**

> "Of course, it goes without saying that clearly, the ordinal is fundamentally important to understanding..."

**Why it's bad:** "Of course," "clearly," and "it goes without saying" are filler that imply the writer is uncertain. If something is obvious, just say it without the qualifier.

**Fix:** "Ordinals define event order. If you know ordinals 1 through 5 have been published, you know the order in which things happened."

---

**AI Slop Pattern 6: Analogies instead of precise explanation**

> "Think of the runtime as a kitchen with one cook and the scheduler as the kitchen manager."

**Why it's bad:** Analogies hide important technical details and often break down exactly where precision matters. They can make concurrency, ownership, and cancellation semantics feel simpler than they are.

**Fix:** Define the actual entities and transitions. "A `goja.Runtime` must be accessed by one goroutine at a time. `runtimeowner.Runner.Call` serializes VM access by scheduling callbacks onto the event loop and associating each callback with a context."

---

## Structure of a Good Chapter

### 1. Opening paragraph

State the purpose of the chapter and what the reader should understand by the end. Not a summary of contents—a statement of intent.

**Good:** "This chapter explains how the Hub routes commands to handlers and why handlers publish events rather than returning values. Understanding this pattern is essential for every phase that follows."

**Bad:** "In this chapter, we will explore the command path, including handlers, the hub, event publishing, and related concepts."

### 2. Conceptual foundation

Build the mental model before showing code. Explain why the design exists before showing how it works.

**Good:** "If handlers returned values directly, the framework would have to decide what to do with those values. That knowledge would have to live somewhere—and it would quickly become tangled."

**Bad:** "Handlers publish events through the event publisher. Let's look at the handler code."

### 3. Code and pseudocode

Ground the explanation in concrete implementation. Show the actual structure, not a generic sketch.

**Good:** Show a real handler with real event types and a real publisher call.

**Bad:** "The handler does some stuff and then publishes events."

### 4. Tables and diagrams

Use these for comparisons, sequences, and architectures. They do work that prose cannot.

**Good:** A table showing UIProjection vs TimelineProjection responsibilities side by side.

**Bad:** Two paragraphs trying to describe the same comparison.

### 5. Trace examples

Show real trace output and walk through it step by step. This connects the teaching text to the working system.

**Good:** Show the actual JSON trace from a Phase 1 submission, with annotations explaining each step.

**Bad:** "The trace shows what happened internally."

### 6. Key points (bullet list)

Surface the most important takeaways in a bullet list. These are the things the reader should remember.

Each bullet should be a complete sentence. The bullets should summarize, not introduce new information.

### 7. Closing

Connect back to the chapter's purpose. "Now that you understand X, you can see why Y matters. The next phase builds on this."

## Interactive Elements

### Controls Placement

When a chapter describes an interactive exercise:

1. **Inline controls in "Try" sections.** If the chapter explains what a control does, put the control near that explanation. The reader should not have to scroll from explanation to action.

2. **Side-by-side layout.** Chapter text on the left, evidence/output on the right. When the reader submits input, results appear immediately adjacent to the controls.

3. **Evidence that teaches.** Raw JSON is not evidence—it's data. Evidence is a rendered view that shows the reader what the trace means. Use icons, step numbers, and readable labels.

### ToggledViewer Pattern

For any evidence panel showing structured data:

- **JSON mode**: Full structural data for debugging. Show the raw JSON with proper formatting.
- **Rendered mode**: Human-readable view that shows meaning, not just structure.

Rendered mode guidelines:
- Event names as readable labels (`LabStarted` → `● Started`)
- Status icons (● in-progress, ✓ complete, ✗ error)
- Key properties on separate lines
- Ordinals dimmed or shown separately (technical detail, not primary meaning)
- Visual hierarchy: event name prominent, details indented

Example JSON → Rendered:

```json
{"step": 1, "kind": "command", "message": "LabStart received"}
```

Rendered:
```
① Command received: LabStart
```

### Widget Inventory for Systemlab

| Widget | Purpose | States |
|--------|---------|--------|
| `ChapterViewer` | Renders chapter markdown with styled prose | loading, ready |
| `ScenarioControls` | Grouped inputs + actions for a scenario | idle, running, complete |
| `ToggledViewer` | JSON ↔ Rendered toggle for evidence | json-mode, rendered-mode |
| `TraceTimeline` | Sequential trace with step numbers | empty, running, complete |
| `CheckList` | Invariant badges | all-pass, partial, all-fail |
| `WebSocketClient` | Simulated client with state indicators | disconnected, connected, subscribed, hydrated |

## Writing Prompts for Quality

Before writing any section, answer these:

1. **What should the reader understand after reading this?** (State it in one sentence.)

2. **Why does this design exist?** (Not how—why. What problem does it solve?)

3. **What would break if this were removed?** (Helps explain importance.)

4. **What code or trace can I show that makes this concrete?** (Abstract descriptions without examples are hollow.)

5. **What is the most common misunderstanding here?** (Address it directly.)

## Example Chapter Structure (Phase 1)

```
1. The Command Path
   1.1 Submit hits the Hub
   1.2 What handlers publish and why
   1.3 Ordinals: why order matters
   1.4 Two projections, one source, different jobs
   1.5 Reading the trace
```

Each subsection:
- Opens with a paragraph that develops the concept
- Includes code or pseudocode
- Uses tables/diagrams where they add clarity
- Closes with key points in bullet form

## Anti-Patterns Summary

| Anti-Pattern | Why It's Bad | Fix |
|-------------|--------------|-----|
| Wandering preamble | Signals insecurity, wastes time | Start with the point |
| Hedged non-claims | Says nothing | Be direct |
| Vague bullet lists | No content | Each bullet is a complete sentence |
| Philosophical throat-clearing | Filler | Show the code, let reader decide |
| Overused qualifiers | Implies uncertainty | Just say it |
| "This is one of those..." | Buys time, adds nothing | Be specific |
| Bullets that are fragments | Incomplete thoughts | Write complete sentences |
| Walls of text | Exhausts reader | Break with code, tables, diagrams |
| "As you can see" | Condescending | Just show it |
| "It's important to note" | Redundant structure | Just note it |

## Quick Reference: Phases and Their Teaching Goals

| Phase | Core Teaching Goal |
|-------|-------------------|
| Phase 0 | What evtstream is, why it exists, what Systemlab is for |
| Phase 1 | Command → Event → Projection flow, canonical events |
| Phase 2 | Watermill bus, consumer-side ordinal assignment, ordering |
| Phase 3 | Websocket transport, snapshot-before-live, reconnect |
| Phase 4 | Chat built ON evtstream (not in it), stop behavior |
| Phase 5 | SQL hydration, restart correctness, cursor preservation |

For each phase: focus on ONE core insight. Build to it. Prove it with working code. Connect it to what came before and what comes after.

9
### The shape of a chapter
Lead, foundations, techniques, each central method in full, a reusable API, then the closing sections.

Every chapter has the same skeleton, so a reader who has finished one knows where to look in the next, and the build can find the parts it needs.

Title and lead. One # Title line, then one paragraph that states the problem, names the mechanism and says what the reader will be able to do afterwards. The renderer prints the lead in grey and puts the section list under it.
Foundation sections. The definitions and derivations the techniques need, in dependency order, each made concrete with its equation, its code and one working example the reader can run; numbers appear only where they teach (step 8).
Technique sections. For each technique: the concept and why it exists, the mathematics, the algorithm as js or text pseudocode, a worked trace, a figure, where it appears in the references, with the parameter or variable that maps to each symbol, a Try it linking a sketch, and an Exercise where one helps.
The method in full. For each central method, one section that puts the whole thing in one place, in the form its kind needs (table below), with its cost measured in the book's unit by the shared implementation. These are the sections a reader comes back to.
Toward a reusable API. The small vocabulary of types and functions this domain reduces to, as signatures with one-line semantics. These sections are later merged across chapters into the book's domain APIs (step 14).
Demos in this chapter (books that explain a collection), a table of every primary demo and the secondary ones discussed, with the section that covers each.
Key points, six to ten complete sentences that summarise and add nothing new.
Further reading, five to twelve sources the writer actually opened, each with one line on why to read it.

The section in full takes a different form for each kind of method:

kind of methodits section in full gives
algorithmcomplete code in the book's language; its invariants, written as assertions; a cost table (best, typical and worst case, extra space) in the book's unit; counts measured with the shared implementation on stated inputs
data structurethe representation and its invariant; a table of operations with their costs; the code for each operation
theorem or identitythe statement; a proof in numbered steps, each one a line the reader can check; a script that verifies the statement exhaustively on small cases or numerically on random ones
numerical methodthe iteration; its order of convergence and the conditions it needs; where it is unstable; error per iteration measured against a closed form or a higher-precision result

Declare the cost model once. The preface or Chapter 1 names the unit the book counts (comparisons, memory accesses, floating-point operations, iterations, messages, bits) and says exactly what counts as one. Every implementation in the book then counts it the same way, so a number in Chapter 3 can be compared with one in Chapter 9. Allocators counted one step for each block examined, each empty list walked, each bit search, each split and each merge; with that rule fixed, its appendix could plot ten allocators on one chart of cost against heap size. Without it, "fast" means something different in every chapter.

End with the methods side by side. A book that teaches several methods for one problem closes with an appendix that runs them all on the same inputs, in the same unit, with one table saying which method meets which need. Allocators' appendix has a scaling plot, a race of six allocators on one trace, a gallery of their heaps at one moment, and a decision table.

The book's 25 chapters have 8 to 10 numbered sections each, 242 in all, averaging about 6,500 characters of prose per section. The skeleton below is what a writer fills in; the rendered column shows how the reader displays it.

A section skeleton, as a writer starts itCopy
## 7.4 Great circles between two cities

Two cities on a globe are joined by the arc of the **great circle** through them, the shortest path on the sphere. [Why it matters here, and what goes wrong without it.]

$$ \mathbf p(t) = \frac{\sin((1-t)\,\Omega)}{\sin\Omega}\,\mathbf a + \frac{\sin(t\,\Omega)}{\sin\Omega}\,\mathbf b , \qquad \cos\Omega = \mathbf a \cdot \mathbf b . $$

[The equation, the code, and one working example the reader can run or change. A number only where it teaches.]

```js
function slerp(a, b, t) { /* … */ }
```

> **Try it.** Open [the arcs sketch](lab:sketch?id=07-spheres/great-arcs) and drag `lift` to 0.

> **Careful.** [The convention trap: which axis is up, which sign is east.]

Rendered

## 7.4 Great circles between two cities

Two cities on a globe are joined by the arc of the great circle through them, the shortest path on the sphere. [Why it matters here, and what goes wrong without it.]

p(t)=sin⁡((1−t) Ω)sin⁡Ω a+sin⁡(t Ω)sin⁡Ω b,cos⁡Ω=a⋅b. \mathbf p(t) = \frac{\sin((1-t)\,\Omega)}{\sin\Omega}\,\mathbf a + \frac{\sin(t\,\Omega)}{\sin\Omega}\,\mathbf b , \qquad \cos\Omega = \mathbf a \cdot \mathbf b . 

[The equation, the code, and one working example the reader can run or change. A number only where it teaches.]

function slerp(a, b, t) { /* … */ }

Try it. Open the arcs sketch and drag lift to 0.

Careful. [The convention trap: which axis is up, which sign is east.]

Careful. Length targets in prose were not followed. The guide asked for 25,000 to 45,000 characters; writers produced 49,700 to 73,400 characters of prose per chapter, plus up to 120,000 characters of figure SVG. If length matters to you, make it a checker rule that fails the build, not a sentence in the guide (lessons).

10
### Figures are computed
A script evaluates the real mathematics and prints the SVG.

A figure drawn by eye shows what the author believes; a figure computed from the formula shows what is true, and the two differ more often than you would expect. So the rule is absolute: every curve, point and label position comes from a script that evaluates the mathematics or runs a port of the library's code, and the writer rounds coordinates to 0.1 and pastes the output into the chapter.

The script below produced Figure S.1 in the worked chapter. It is typical in three ways. The panels share a mapping from data to pixels (X, Y), so ticks and curves cannot disagree. The curves are sampled densely, 100 points per piece, and the derivatives are drawn in three pieces because they can jump at 0 and 1; a first version drew one polyline through the jump and showed a sloped line where the function is discontinuous, which looking at the PNG caught. And colour comes only from classes.

generatorsrc/figs/smoothstep.jsCopy
// smoothstep.js — Figure S.1: the clamped ramp, smoothstep and smootherstep, with their first and second derivatives.
// Run: node smoothstep.js > smoothstep.svg. Every coordinate below is computed; nothing is placed by eye.
const f = {
  linear: { v: (t) => t, d1: () => 1, d2: () => 0 },
  smooth: { v: (t) => t * t * (3 - 2 * t), d1: (t) => 6 * t * (1 - t), d2: (t) => 6 - 12 * t },
  smoother: { v: (t) => t * t * t * (t * (6 * t - 15) + 10), d1: (t) => 30 * t * t * (t - 1) * (t - 1), d2: (t) => 60 * t * (t - 1) * (2 * t - 1) },
};
const STYLE = { linear: 'class="mut dash"', smooth: 'class="ink"', smoother: 'class="acc"' };
const r = (x) => Math.round(x * 10) / 10;

// one panel: x in [-0.25, 1.25] so the clamp outside [0, 1] is visible; y range given per panel
function panel(x0, y0, w, h, ymin, ymax, key, title, ticks) {
  const X = (t) => x0 + (t + 0.25) / 1.5 * w, Y = (v) => y0 + h - (v - ymin) / (ymax - ymin) * h;
  let s = `<text x="${x0}" y="${y0 - 10}" class="lbl mut">${title}</text>\n`;
  s += `<line x1="${x0}" y1="${r(Y(0))}" x2="${x0 + w}" y2="${r(Y(0))}" class="hair" stroke-width="1"/>\n`;
  for (const t of [0, 1]) s += `<line x1="${r(X(t))}" y1="${y0}" x2="${r(X(t))}" y2="${y0 + h}" class="hair" stroke-width="1"/><text x="${r(X(t))}" y="${y0 + h + 14}" text-anchor="middle" class="mut" font-size="10">${t}</text>\n`;
  for (const v of ticks) s += `<text x="${x0 - 6}" y="${r(Y(v) + 3.5)}" text-anchor="end" class="mut" font-size="10">${v}</text><line x1="${x0 - 3}" y1="${r(Y(v))}" x2="${x0}" y2="${r(Y(v))}" class="mut" stroke-width="1"/>\n`;
  for (const name of ['linear', 'smooth', 'smoother']) {
    // the value is continuous everywhere; derivatives can jump at 0 and 1, so draw them in three pieces
    const pieces = key === 'v' ? [[-0.25, 1.25]] : [[-0.25, 0], [0, 1], [1, 1.25]];
    for (const [a, b] of pieces) {
      const pts = [];
      for (let i = 0; i <= 100; i++) {
        const t = a + (b - a) * i / 100, c = Math.min(1, Math.max(0, t));
        const v = key === 'v' ? f[name].v(c) : (a >= 0 && b <= 1) ? f[name][key](t) : 0;
        pts.push(`${r(X(t))},${r(Y(v))}`);
      }
      s += `<polyline points="${pts.join(' ')}" fill="none" ${STYLE[name]} stroke-width="${name === 'linear' ? 1 : 1.6}"/>\n`;
    }
  }
  return s;
}

let svg = `<svg viewBox="0 0 680 250" font-size="11">\n`;
svg += panel(40, 40, 180, 150, 0, 1, 'v', 'value f(t)', [0, 0.5, 1]);
svg += panel(268, 40, 180, 150, 0, 2, 'd1', "first derivative f′(t)", [0, 1, 1.5, 2]);
svg += panel(496, 40, 180, 150, -6, 6, 'd2', "second derivative f″(t)", [-6, 0, 6]);
// the jumps that matter: smoothstep's second derivative is +6 just inside t = 0 and −6 just inside t = 1, 0 outside
const X3 = (t) => 496 + (t + 0.25) / 1.5 * 180, Y3 = (v) => 40 + 150 - (v + 6) / 12 * 150;
for (const [t, v] of [[0, 6], [1, -6]]) svg += `<circle cx="${r(X3(t))}" cy="${r(Y3(v))}" r="3" class="f-ink"/><circle cx="${r(X3(t))}" cy="${r(Y3(0))}" r="3" class="f-paper" stroke="currentColor"/>\n`;
// legend
svg += `<line x1="40" y1="232" x2="64" y2="232" class="mut dash" stroke-width="1"/><text x="70" y="236">clamp(t)</text>`;
svg += `<line x1="150" y1="232" x2="174" y2="232" class="ink" stroke-width="1.6"/><text x="180" y="236">smoothstep 3t² − 2t³</text>`;
svg += `<line x1="330" y1="232" x2="354" y2="232" class="acc" stroke-width="1.6"/><text x="360" y="236" class="acc">smootherstep 6t⁵ − 15t⁴ + 10t³</text>\n`;
svg += `</svg>`;
if (require.main === module) process.stdout.write(svg); else module.exports = () => svg;

value f(t)

0
1
0
0.5
1

first derivative f′(t)

0
1
0
1
1.5
2

second derivative f″(t)

0
1
-6
0
6

clamp(t)smoothstep 3t² − 2t³smootherstep 6t⁵ − 15t⁴ + 10t³
Figure 10.1. What the generator prints, rendered by the book's own renderer. Switch the page theme at the top right: the drawing follows, because it names roles (ink, mut, acc) rather than colours.
The checking loop for figures is mechanical up to the last step. The chapter checker parses each SVG, rejects anything the reader's sanitiser would strip (scripts, style elements, external hrefs, image), rejects classes outside the figure vocabulary, warns on hard-coded colours, and requires the caption. Then it injects a stylesheet that maps the classes to the light theme, renders every figure to a PNG with resvg, and writes them to a folder. The last step is not mechanical: the writer looks at every PNG and fixes overlapping labels, clipped text and wrong constructions. Several writers reported fixing label overlaps this way; a checker that only parses would have passed them.

Figures in the book are drawings for reading, not decoration: a construction (Snell's law at a boundary), a comparison (three blur kernels side by side), a sequence of states (FLIP's First, Last, Invert, Play), or a parameter sweep (overshoot against damping). Each is followed by a caption that says what to look at, which carries more of the teaching than the drawing does.

one segment, two strokes (scale 2:1)

δ·L

2δ·L

bow
C₁
C₂
P₁ ± box
P₂ ± box
seed 163355, roughness 2.5, bowing 4, L = 180, gain 1
stroke 1: δ = 0.334, bow = 16.9 px up, ends ±5.0; stroke 2 (grey): δ = 0.338, ends ±2.5
roughness gain g(L)

0

200

500

700

0

0.4

0.9

1

segment length L (px)
linear
Figure 20.1. One segment of length 180 px with the parameters exaggerated (roughness 2.5, bowing 4) so the construction is visible. Both strokes start and end inside the red jitter boxes, ±5\pm 5 px for the first stroke and ±2.5\pm 2.5 px for the grey second one; the red arrows are the bow added at δL\delta L and 2δL2\delta L, 16.9 px against a bound of ρβoL/200=18\rho\beta o L/200 = 18 px. Right: the gain that damps segments longer than 200 px.
Books about algorithms and numerical methods need more kinds than those four, because their subject is usually a process: a state that changes step by step, a cost that grows with the input, an error that shrinks with each iteration. The table lists the kinds we use. Each new one has an example below, computed the same way as Figure 10.1, and the generators are short enough to copy.

kindshowsexample
constructionhow a quantity is built, step by geometric stepSnell's law at a boundary
comparisontwo or three methods on the same inputthree blur kernels side by side
sequence of statesa few chosen moments, in orderFLIP's First, Last, Invert, Play; a walkthrough
parameter sweepone output against one parameterovershoot against damping
cost against sizemeasured cost against problem size on log–log axes, with fitted slopesFigure 10.2
convergenceerror after each iteration, on a log scaleFigure 10.3
distribution over seedsone measured quantity over many random runsFigure 10.4
state over timethe whole state after every step, stackedFigure 10.5; an array after every pass of a sort
small multiplesevery method on the same input, on the same scaleFigure 10.5
inputsthe data or workload itself, before any method runs on itFigure 10.6

Every playground that animates gets a static figure of its whole run. A reader learns from a sketch only while it is open, and only at the moment on screen. A figure of state over time shows every moment at once, beside a caption that says what to look at, and it survives printing. Allocators' first draft showed most of its behaviour only in playgrounds; the person asked for diagrams of layouts and workloads outside the animated view, and the figures added in response include Figures 10.5 and 10.6.

81632641282565121,0242,0484,096n, elements (log scale)2²2⁶2¹⁰2¹⁴2¹⁸2²²comparisons, median of 21 random permutations (log scale)fitted slope, n ≥ 256insertion sortslope 2.00 · 4,221,857 at 4,096heapsortslope 1.17 · 85,644 at 4,096quicksort, random pivotslope 1.18 · 55,375 at 4,096merge sortslope 1.17 · 43,989 at 4,096
Figure 10.2. Cost against size. Comparisons made by four sorts on random permutations of 8 to 4,096 elements, the median of 21 permutations per point, on log–log axes; all four count through one comparison function. On these axes a slope is the exponent of growth. Insertion sort's fitted slope over n ≥ 256 is 2.00, so doubling n quadruples its cost. Quicksort, heapsort and merge sort have slopes of 1.17 to 1.18, which is what n log₂ n looks like over this range (its own slope from 256 to 4,096 is 1.15), not a sign of something worse. At 4,096 elements insertion sort makes 4,221,857 comparisons and merge sort 43,989.

01020304050iteration110⁻⁴10⁻⁸10⁻¹²10⁻¹⁶spacing of doubles near √2, 2⁻⁵²|x − √2| after each iteration (log scale)Newton from 1reaches 2⁻⁵² at iteration 5secant from 1 and 2reaches 2⁻⁵² at iteration 6bisection on [1, 2]reaches 2⁻⁵² at iteration 49
Figure 10.3. Convergence. Three ways to compute √2 in double precision, with the error after each iteration on a log scale. Bisection halves its interval each step, so its error bound falls by one bit per iteration; the error itself jumps about under that bound and reaches 2⁻⁵², the spacing of doubles near √2, at iteration 49. The secant method takes 6 iterations. Newton's method, x ← (x + 2/x)/2, takes 5: its error goes from 2.45 × 10⁻³ to 2.12 × 10⁻⁶ to 1.59 × 10⁻¹², so the number of correct digits doubles each step, which is what quadratic convergence means.

9,00010,00011,00012,00013,00014,000comparisons to sort one permutation of 1,000 elements, 2,000 pivot seeds050100150runs per 100-comparison binexpected 2(n+1)H(n) − 4n = 10,9865–95 % of runs: 10,129 to 12,179fastest 9,757, slowest 13,746
Figure 10.4. Distribution over seeds. Comparisons made by quicksort with a uniformly random pivot, sorting the same permutation of 1,000 elements 2,000 times with different pivot seeds. The median run makes 10,884 comparisons and 90 % of runs fall between 10,129 and 12,179 (grey band). The mean, 10,989, is within 0.03 % of the expected value 2(n+1)H(n) − 4n = 10,986 (red). The distribution leans right: the fastest run made 9,757 comparisons and the slowest 13,746. A single run could have reported any of these; the worst case, n(n−1)/2 = 499,500, never occurred.
A cost claim and a convergence claim are both measurements, so draw them as Figures 10.2 and 10.3 do, with the fitted slope or the digits gained per step in the caption. A claim about typical behaviour of a randomized method needs a distribution, as in Figure 10.4, because one run is an anecdote. The next two figures come from Allocators.

04080120160opfirst fit020482 failedbest fit020482 failedsegregated fit020482 failedHalf-fit020484 failedTLSF, J = 3020482 failedbuddy020483 failedFigure 10.5. State over time, as small multiples, from Allocators (its Figure A.3). One trace of 160 allocations and frees replayed by six allocators; each panel is one allocator's 2,048-byte heap after every operation, stacked downward. Black is allocated, light grey is padding inside allocated blocks, white is free, and the red line is the end of the highest allocated block; red ticks at the right are failed allocations. The same trace gives visibly different layouts. The buddy system puts every large request at a multiple of 512 bytes and pays in padding, and Half-fit fails twice while it still holds a free block large enough.
Draw the inputs. Generated inputs are code, and code can be wrong in ways no figure of the output reveals. Allocators' chapters described the ramp workload as one where long-lived blocks accumulate among short-lived ones; every result on ramp traces looked plausible. Drawing the inputs themselves, in Figure 10.6, showed a short ramp and then a plateau, and the text was corrected. Draw every generator's output once, and describe a generator by what it measurably produces rather than by its name.

random trace85 allocations · sizes 8–96 · peak live 964 bytes1,4000a1a8504080120160operation10 live at the endphased trace87 allocations · sizes 12–96 · peak live 1,260 bytes1,4000a1a8704080120160operation14 live at the endramp trace88 allocations · sizes 8–96 · peak live 900 bytes1,4000a1a8804080120160operation16 live at the endmixed trace80 allocations · sizes 8–340 · peak live 824 bytes1,4000a1a8004080120160operation0 live at the endFigure 10.6. Inputs, from Allocators (its Figure 3.3). The four workload generators the book's playgrounds use, with their default settings. The top of each panel is the bytes requested by live blocks after each operation. Below it, each allocation is a line from the operation that allocates it to the one that frees it; thicker lines are larger requests, and red lines are blocks still live at the end. The figure showed that the generator named ramp does not ramp: its first nine blocks are never freed, and live memory climbs for about 20 operations and then holds steady.
Keep figures of many states small. A figure that draws a state per step grows with the number of steps times the number of objects, and a naive generator writes one rectangle per object per step. Three steps keep it small: merge neighbouring cells of the same class in a row into one rectangle; merge identical rectangles in consecutive rows into one taller rectangle; and emit each class as a single path. Allocators' gallery of six heaps went from 317 KB to 59 KB this way, and an eleven-frame walkthrough from 208 KB to 33 KB; Figure 10.5 draws 960 heap states in 55 KB. Make a size cap per figure a checker rule; 60 KB covered every figure in Allocators.

Walkthroughs. When a few discrete steps carry the idea (one insertion, one split and merge, one probe of a search), a walkthrough shows them one frame at a time with a caption for each, and the reader steps with Prev, Next, the dots or the arrow keys. The specimen is in Molecules. In the dialect a walkthrough is one line naming its generator, followed by its caption paragraph:

<!-- walk:bsearch -->

**Walkthrough 3.2.** Binary search for 73 in 16 sorted numbers, one probe per frame.

// walks/bsearch.js: frames from the real implementation; the generator asserts each frame's state
module.exports = () => ({ title: 'Binary search, one probe per step', frames: [{ svg, caption }, …] });

The generator produces its frames from the implementation the chapter describes and asserts that the state drawn in each frame is the implementation's state at that step, so a walkthrough cannot drift from the code it explains. The checker lints every frame as a figure. Allocators has four: coalescing, one TLSF allocation, a buddy split and merge, and the phases of Robson's adversary.

11
### Sketches are runnable ports
One contract: a module that draws, headless in node and live in the reader.

A sketch ports one technique to plain JavaScript and draws it with named parameters. It is a teaching instrument, not a demo clone: it labels what is on screen, it exposes the parameters that map to symbols in the text, and its t = 0 frame is already informative. The contract is small enough to state completely.

contractharness/run.js, the sketch contractlines 1–20Copy
#!/usr/bin/env node
// run.js — render an Uncommon Math sketch headlessly so it can be checked and looked at.
//
//   node run.js <sketch.js> [--t 0,1,2.5] [--out dir] [--size 480x320] [--param name=value ...]
//                           [--mouse x,y] [--sheet]
//
// A sketch is a CommonJS module with this shape (the same require/exports model as the workbench files):
//
//   exports.meta  = { title, chapter, about, size: [w, h], params: { name: { value, min, max, step } | { value, options } } }
//   exports.setup = ({ w, h, params }) => state              // optional, called once
//   exports.draw  = (ctx, env) => { ... }                     // Canvas 2D, called once per rendered time
//   exports.frag  = (x, y, env) => [r, g, b] | [r, g, b, a]  // optional instead of draw: a CPU "fragment shader",
//                                                            //   x, y in pixels (pixel centres), channels in 0..1
//   env = { w, h, t, frame, dt, params, state, mouse: { x, y, down } }
//
// Sketches must be self-contained: no DOM, no network, no npm imports. Math.random is allowed but
// a seeded generator is preferred so a frame is reproducible.
//
// Output: one PNG per time (and a contact sheet with --sheet). The process exits non-zero if the sketch
// throws or every rendered frame is a single flat colour.

parameter speccontrol in the readerexample
{ value: 3, min: 1, max: 4, step: 1 }range slider with its valueorder of a Bayer matrix
{ value: 'bayer', options: ['bayer', 'fs'] }selectdither algorithm
{ value: true }checkboxshow derivatives
{ value: '#e2001a' }colour pickerink colour
any of the above with label: 'edge0'the label replaces the keyreadable names

Use draw(ctx, env) for anything with lines, text and shapes, and frag(x, y, env) when the technique is per-pixel (dithering, noise, distance fields); the runner calls frag for every pixel centre and writes the result, so a frag sketch is a CPU fragment shader. Seed every random choice with an inline generator, because a sketch whose frames differ on every run cannot be checked:

// mulberry32: a 32-bit seeded generator, small enough to paste into any sketch
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

Keep a frame under about 300 ms at the default size; the reader redraws slower sketches four times a second instead of every frame, and says so. Writers reported first frames from a few milliseconds up to about 330 ms; later frames reuse cached work and are faster. Both kinds run below: the Bayer ramp is a frag sketch, the smoothstep sketch is a draw sketch. Press Edit source, change a number and press Run.

Sketches that play a sequence. An algorithm, an iteration or a simulation is a sequence of states, and a reader needs to stop it, step it and go back. The convention is small. The sketch declares a step parameter whose value −1 means play, maps time or the pinned step to a step index, and reports the length of the sequence and the step shown in env.tl. The bench then shows a timeline under the canvas: first, back, forward and last buttons, a scrubber and a k / n counter, with the arrow keys, Home and End working when the canvas has focus. A link can open a sketch at one step, already paused: lab:sketch?id=06-tlsf/tlsf-lab&step=51.

// the step convention: `step` is a parameter whose value −1 plays; the sketch reports { n, k } in env.tl
exports.meta = { /* … */ params: { step: { value: -1, min: -1, max: 496, step: 1, label: 'step (−1 plays)' },
                                   rate: { value: 6, min: 1, max: 30, step: 1, label: 'steps per second' } } };
function stepAt(env, n, rate) {
  const s = env.params.step;
  const k = s >= 0 ? Math.min(n, Math.round(s)) : Math.min(n, Math.floor((env.t * rate) % (n + 2 * rate)));
  if (env.tl) { env.tl.n = n; env.tl.k = k; env.tl.rate = rate; }   // the bench draws the timeline from this
  return k;
}

The sketch below follows the convention. It runs insertion sort one comparison per step, comparisons being the cost unit for sorting, and stacks the array after every pass under the bars: a state-over-time figure inside the playground. Set input to reversed and every comparison shifts, 120 of them for 16 elements; set it to sorted and there are 15.

Kinds of playground. One sketch per technique is the start. A book about methods needs five kinds, and the plan (step 5) should say which each chapter gets.

kindwhat it showsexample in Allocators
explorerone function over all its inputs, with the intermediate values on screenthe TLSF mapping explorer: a size, its bits, its row and sub-bin
stepperone method on one input, one step at a time, with the timelinethe buddy system splitting and merging along a trace
raceseveral methods on the same input, side by side, with their costssix allocators replaying one trace
scalingcost against problem size on log–log axes, with fitted slopesten allocators' steps per call as the heap grows
worst-case builderan input constructed to defeat a method, and the method failing on itRobson's adversary program fragmenting a heap phase by phase

One implementation, shared. In Allocators each allocator was written once, in its chapter's sketch, and everything else used that code: other sketches load it with require('book:06-tlsf/tlsf-lab'), and figure generators and check scripts load the same module in node. A bug fixed once is fixed in the playground, in every figure drawn from it and in every number asserted against it. The contract above says sketches are self-contained; the exception is the book's own code, its shared library and its other sketches, which the reader resolves from book.json. Start the shared library before the first chapter: Uncommon Math's appendix found 75 of its 113 sketches pasting their own copies of the same helpers.

Seeds are parameters. A result from one random input is an anecdote. Make the seed a parameter, so a reader can change it and see whether what the text describes is typical, and back claims about typical behaviour with a distribution, as Figure 10.4 does.

Scenes, when the book is built from scroll. A book about scroll-driven pages replaced most sketches with scenes. A scene module registers a label, an aspect for the desk and one for the phone, and a render function of p alone; the reader pins its figure on a sticky stage, places one step card per beat, and draws the same function at each hold for stills mode. Its contract is as strict as a sketch's and cheaper to check, because the figure depends on one number. The checker renders every scene at 41 values of p in two orders and requires identical output, requires the figure to stand still inside each hold and to change between holds, renders the phone composition the same way, and caps cards at 60 words. These rules cost milliseconds and run on every pass. The browser test adds what needs a browser: that each beat lands on its card, that cards never cover the figure on a phone, that keyboard paging stops at every hold, that a resize keeps the reader's place, and the frame budget (step 12).

12
### Check mechanically, then look
Scripts every writer runs until they pass, a browser test of the reader in two tiers, and one rule nobody can automate.

Each writer gets two tools and one obligation. The chapter checker validates the dialect, and the sketch runner renders sketches headless. The obligation is to look at what they produce. The definition of done in the style guide names all three, and writers are told not to stop until it holds.

checkrulewhy it exists
titleexactly one # Title linethe reader takes the chapter title from it
numberingevery ## is N.k Title, except the three closing sectionsthe contents rail and cross-references cite sections by number
mathKaTeX parses every $…$ and $$…$$a parse error renders as raw TeX in grey
prose HTMLno raw tags outside code and figuresthe renderer escapes them; they would show as text
linkslab: verbs are demo, sketch or book; ids exista dead link into the bench is worse than no link
figure safetyno script, style, image, foreignObject, external hrefthe sanitiser strips them, silently changing the drawing
figure colourclasses from the vocabulary only; warn on hex colourshard-coded colours break the dark theme
captionevery figure followed by Figure N.k.the caption carries the teaching
sketch runsno throw in setup or draw at the sampled timesthe reader shows the error instead of the sketch
sketch drawsat least one frame is not a single flat colourcatches a sketch that runs but draws nothing
link parametersparameters in lab:sketch links exist in the sketch's meta.params and are in rangean unknown parameter is ignored, so the reader sees the defaults instead of the case the text describes
walkthroughsevery frame passes the figure rules; the walkthrough is followed by Walkthrough N.k.the same reasons as for figures
figure sizeeach figure under a cap, such as 60 KBa figure of many states can grow to hundreds of kilobytes
sourceseach method in the glossary links a source at its first usea reader should not have to search for who introduced an idea
orderno glossary term is used before the paragraph that defines itthe order of ideas is what a textbook adds to its sources
numbersthe chapter's check script exits 0see below

$ node harness/check.js chapters/11-dither.md --figs
11-dither.md: 99321 chars, 6 figures, 17 demos linked, 5 sketches linked
  figures rendered to harness/_figs

$ node harness/run.js sketches/11-dither/dither-lab.js --t 0,1,2 --sheet
t=0  31 ms  ok  sketches/11-dither/_render/dither-lab-t0.png
t=1  9 ms  ok  sketches/11-dither/_render/dither-lab-t1.png
t=2  3 ms  ok  sketches/11-dither/_render/dither-lab-t2.png
sheet sketches/11-dither/_render/dither-lab-sheet.png
Dither lab: 3 frames, 640x360, total 178 ms

At the end of the run every one of the 25 chapters passed the checker and every one of the 113 sketches rendered. The checker's rules also run in this page: the markdown playground lints as you type.

Check the method, not only the page. A subject book makes claims the dialect checker cannot see, so each chapter gets a check script that asserts them and reruns on every build. Allocators needed this most when its shared step counting changed: one edit moved numbers in several chapters at once, and sentences that had been true were no longer. Four kinds of assertion cover most of what goes wrong:

A fast implementation agrees with a naive one on random inputs: a sort with the built-in sort, an allocator's free space with a byte map, a tree's contents with a sorted array.
Invariants are assertions inside the implementation, so every sketch frame, figure and check runs them.
A claim that can be brute-forced on small cases is checked exhaustively, for every input up to the size where that is still quick.
A claim about growth is measured: fit the slope of cost against size and fail if it differs from the claim by more than a stated tolerance. A numerical result is compared with a closed form or a higher-precision computation, with the tolerance written down.

checkchecks/03-sorting.js, the shape of a chapter checkCopy
// checks/03-sorting.js: claims in Chapter 3's prose, asserted against the code that produced them
const assert = require('assert');
const { insertion, merge, perm, rng } = require('../lib/sorting.js'), { slope } = require('../lib/measure.js');
const comparisons = (sort, a) => { const c = { n: 0 }; sort(a, c); return c.n; };

assert.equal(comparisons(insertion, perm(16, rng(3))), 84);           // "84 comparisons on the default input"
assert.equal(comparisons(insertion, [...Array(4096).keys()]), 4095);  // "n − 1 on sorted input"
for (let s = 1; s <= 200; s++) {                                      // agrees with a naive reference
  const a = perm(64, rng(s));
  assert.deepEqual(merge(a.slice(), { n: 0 }), a.slice().sort((x, y) => x - y));
}
assert(Math.abs(slope(insertion, [256, 4096]) - 2) < 0.05);           // "grows with slope 2.00"

Assert what a reader reasons with, and nothing of the toolchain. A check script covers the numbers a reader works with: results of formulas, measured values, figures from a source's table. It does not assert every digit in the prose, and it never reads the toolchain (the reader's code, the checker, the style guide) to confirm what the prose says about it. In Scroll-Linked Motion writers asserted every digit, 97 to 206 assertions a chapter, many of them years and section numbers; and checks that parsed the reader app's source broke each time the reader was fixed, which sent a writer back at least four times. A fact about the toolchain is written into the check as a literal, and the coordinator keeps it true; the checker now rejects a check that names a toolchain file.

Then test the reader in a browser. Every check above tests the book's content, and none of them opens the page a reader will use. Allocators' reader passed all its content checks and still had four bugs. The canvas was blurred on a high-density screen, because it was stretched to fill its pane from a backing store of one pixel per CSS pixel. The source editor stopped painting highlighted code once it scrolled. On a phone the panes were wider than the screen. And the link to the appendix did nothing, because the router only knew numbered chapters. The person reading the book found the first two; a short browser script found the other two, and would have found all four before anyone read the book.

testreader.test.mjs, the browser test of the built readercondensedCopy
// reader.test.mjs (condensed): open the built book as readers will, and fail on what they would see
for (const [width, scheme] of [[1440, 'light'], [1440, 'dark'], [390, 'light'], [390, 'dark']]) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2, colorScheme: scheme });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  for (const ch of book.chapters) {                       // every chapter, the preface and appendices included
    await page.goto(`${url}#ch${ch.n}`);
    for (const link of await page.$$('a[data-lab]')) await openAndCheck(page, link);   // Try it opens its sketch
    for (const walk of await page.$$('figure.walk')) await stepThrough(walk);          // Prev, Next, keys
  }
  await assertCanvasSharp(page);       // backing store width = displayed width × devicePixelRatio
  await assertEditorScrolls(page);     // highlighted code still painted after scrolling the source
  await stepTimeline(page);            // buttons, scrubber, arrow keys
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);   // nothing too wide
  assert.deepEqual(errors, []);
  await page.screenshot({ path: `shots/${width}-${scheme}.png` });                         // then look at them
}

Then look at the screenshots, as with figures: a page that passes every assertion can still be unreadable in dark mode.

Two tiers. The browser test is the most expensive check, so run it where its result changes a decision. Writers run a quick tier once per finished pass: a desk and a phone viewport, a screenshot of every step, the stills and the demos, under a minute a chapter. The coordinator runs the full tier once per chapter, at release: more widths, the dark theme, a landscape phone, keyboard paging, and the frame budget measured with the CPU slowed 4×, best of three runs, on a quiet machine. On a 2-core machine shared by four writers, one scene's 95th percentile ranged from 5 to 10.6 ms between runs, and writers trimmed scenes to beat noise; while writing, check the cause statically instead (a scene keeps the same elements at every p). Take screenshots the size of the viewport: an element screenshot of a tall region forces a full-page capture, and one took 30 s and crashed the run. And test what happens after load: a resize, a rotation, a phone toolbar sliding, a restore from the back-forward cache, and Tab in both directions. Scroll-Linked Motion's reader lost its reader's place on a resize and let focus land under a pinned figure until the shipping chapter's own tests found both.

Before these rules, the first four parts of Scroll-Linked Motion cost 643 number assertions, 410 screenshots for each full browser run and 216 review findings, 153 of them low. The checks that paid most were the ones that look: the newcomer reads and a screenshot of every step on a desk and a phone.

13
### Read it as a newcomer, in order
Mandatory. A fresh reader who knows nothing of the subject reads each chapter; the chapter is revised before the next one is read.

An author cannot read a chapter as its reader will. Every check in step 12 tests what the chapter claims; none tests whether someone who knows nothing about the subject can follow it. In Modern Compiler Construction, the first two chapters passed every check: 62 numbers asserted against the code, the chapter checker and the browser test. Their author had also reread them. One newcomer read still found 123 problems. Liveness carried pruned SSA, a cost measurement, conventional SSA and a figure caption, and was never defined. Nothing showed where an IR sits in a compiler. A dozen compilers were named and never introduced. A count used two meanings of k in the same section, and a sentence about reaching definitions was false as written. No script finds these, because a script does not know which words a newcomer is missing.

The rule. Every chapter, the preface and every appendix get a newcomer read after they pass step 12 and before they are published. The reader is a separate agent that did not write the chapter. It is briefed as a capable newcomer: a student or a programmer who has never studied the subject. It reads linearly, as a newcomer does: from the chapter's first line to its last, never skipping ahead to find a definition, and it looks at each figure where the text places it. It reports a confusion at the line where it occurs, not at the line where it is later cleared up. It reports and does not edit. A person reading along does not replace it, because that person already knows what the book is about.

In order. Review and revise strictly in book order: the preface, then Chapter 1, then Chapter 2. The reviewer of chapter N also reviews chapters 1 to N − 1, as already revised. That usually does not mean reading them in full. It means checking that the order moves along in a pedagogical manner. It goes through each earlier chapter's opening, section headings, bold definitions, figures and key points, and the glossary entries it added, enough to know what the book has established and how. Then, reading chapter N, it reports four kinds of problem across the chapter boundary. Chapter N may assume something no earlier chapter established. It may re-explain, or contradict, something an earlier chapter settled. The difficulty may jump between the end of one chapter and the start of the next. Or an idea may sit in the wrong chapter, needed earlier or taught too soon. A fix often belongs earlier than the chapter where the confusion surfaced. A term every chapter needs moves into the preface, and a definition moves to the section that first leans on it. When a revision changes an earlier chapter, rerun the reads from that chapter onward. Drafts may still be written in parallel, as in Uncommon Math, but the newcomer reads and revisions go one chapter at a time, in order. That is what keeps the order of ideas coherent across the whole book, not only inside each chapter.

What the reader reports. Each finding gives the location and an exact quote, a category and a severity, what the reader did not understand or had to guess, and the smallest fix that would have helped. The categories are undefined term, order (used before it is explained), difficulty jump, confusing or contradictory, missing motivation, unexplained figure or code, assumed background, and number noise (numbers that did not help). The reader reports every high and medium problem and at most ten low ones, the ten that would help most: uncapped, the reads of Scroll-Linked Motion returned 38 to 48 findings a chapter, three quarters of them low. The report ends with a term inventory: every technical term and piece of notation, where it is first used and where, if anywhere, it is defined. It also lists what worked and the top issues ranked by harm to a newcomer.

Then write notes, then revise. Before changing the chapter, the writer writes review notes, following the second pass of the textbook-authoring skill (step 8). The notes separate technical corrections, where the text was wrong, from comprehension gaps, group the gaps by the fix that closes them, and list what the reader said worked, so the revision keeps it. Then revise the whole chapter, reconcile its examples, figures and prose, rerun step 12, and add every term the review surfaced to the glossary. From then on the term-order rule keeps it in place. Triage before revising: fix every high and medium finding and every item in the reader's top issues, fix a low one only when the fix is a few words or a line of code, and record each decline with one line of reason. With that rule each chapter of Scroll-Linked Motion needed one revision instead of two.

checkthe term-order rule, condensed from harness/check.jsCopy
// harness/glossary.js: each term and the spellings that count as a use; it grows with every newcomer read
['live', 'live|liveness|live-in|live-out'],
['dominance frontier', 'dominance frontiers?|frontiers?'],
['static single assignment', 'static single assignment|SSA', { cs: true }],

// harness/check.js: over the book in reading order (preface, 1, 2, ...), each chapter's opening paragraph,
// headings, code and link targets skipped: no paragraph before a term's **bold** definition may use it,
// unless the use points to the definition within a few words: "(§1.3)", "(Section 2.5)", "(Chapter 6)"
const d = paras.findIndex((p) => boldSpans(p.text).some((s) => spelled.test(s)));
if (d < 0) err('glossary', `"${term}" is never defined in bold`);
for (let i = 0; i < d; i++) for (const m of paras[i].text.matchAll(use)) {
  if (POINTER.test(paras[i].text.slice(m.index + m[0].length))) continue;
  err(paras[i].file, `"${m[0]}" is used before "${term}" is defined`); break;
}

The rule is mechanical and the newcomer read is not, and the book needs both. The read finds the gaps. The glossary records each one once it is closed, so a later edit cannot reopen it. In Modern Compiler Construction the rule checks 98 terms over 150 paragraphs. On the first revision it caught five uses the rewrite had moved ahead of their definitions, all in sentences written to fix other findings.

A technical review is a separate pass with a different reader: an expert who recomputes the numbers, opens every cited source and compares figures with prose. It does not replace the newcomer read, and the newcomer read does not replace it. Run it after the revision, so that it checks the text that will ship, or beside the newcomer read, with one revision against both reports: Scroll-Linked Motion did the second from its third chapter on and saved a round per chapter. Brief the technical reviewer on what not to report: rounding, approximations the text presents as such, version disputes between sources, edge cases that do not change what the reader does. Before its owner said that accuracy should serve the lesson, that book's first technical review returned 19 findings, 14 of them low; with a brief that says what not to report, later reviews returned five to ten. The brief is in Briefs and messages.

briefprompts/newcomer.txt, the brief for one chapterCopy
You are a {second-year computer science student | programmer who has shipped web apps} who has never studied
{SUBJECT}. You know how to program and what a graph and a tree are; you know nothing else about this field.

First, review the chapters before this one: {LIST OF EARLIER CHAPTER FILES, AS REVISED}. You need not read
them in full. Go through each one's opening paragraph, section headings, bold definitions, figures and key
points, and the glossary ({GLOSSARY FILE}), until you know what the book has established and in what order.

Then read {CHAPTER FILE} linearly, from its first line to its last, as if it were your only explanation.
Do not skip ahead to look for a definition; report a confusion at the line where it occurs. Look at each
figure (PNG previews in {FIG DIR}) and code excerpt where the text places it. Do not edit any file.

Report every place where you would get stuck: every high and medium problem, and at most ten low ones, the ten that would help most. For each finding give:
- location (section number) and an exact short quote;
- category: undefined-term | order (used before it is explained) | difficulty-jump | confusing or
  contradictory | motivation (why should I care?) | figure-or-code | assumes-background | number-noise; and severity:
  high | medium | low;
- "Student:" what you did not understand, what you guessed, and what you checked against an example
  and found not to hold;
- "Fix:" the smallest change that would have helped: a definition, a worked example, a sentence moved
  earlier, a figure of the input, a gloss of a name.
Check every count and claim you can against the chapter's own examples, and say so when they disagree.

Separately, report progression across chapters: what this chapter assumes that no earlier chapter
established; what it re-explains or contradicts from an earlier chapter; any jump in difficulty from the
end of the previous chapter to the start of this one; and any idea that belongs in an earlier or a later
chapter.

Then give: a term inventory (every technical term and notation: where first used, where defined, or
"never"); what worked, so the revision keeps it; and the top issues ranked by harm to a newcomer.
Be concrete, quote the text, and do not soften. Write the report to {REVIEW DIR}/{NN}-newcomer.md.

The chapter passes step 12: checker, chapter checks, renders, browser test.
Every earlier chapter has had its newcomer read and its revision.
A fresh agent, briefed as a newcomer, reviewed the earlier chapters for progression, read this one linearly and wrote its report; it edited nothing.
Review notes written before revising: technical corrections, comprehension gaps grouped by fix, what to keep. Every high and medium finding and every top issue is fixed; a low one only where a line does it; each decline is recorded.
Each fix is placed where the reader first needs it, in this chapter, an earlier one or the preface; progression findings are fixed across the chapter boundary; earlier chapters that changed have had their later reads rerun.
Every term the report named is in the glossary, defined in bold, and the term-order rule passes.
Step 12 passes again on the revised chapter, and the chapter is published only now.

14
### Run the writers
Waves, progress you can see, and messages that change course.

Concurrency. The session allowed 20 writers at once, so the run went in two waves: twenty started together, and each of the last five started the moment a first-wave writer finished. If you have more chapters than slots, put the chapters you most want checked in the first wave; late starters are the ones that receive any mid-run change of plan earliest in their work.

Progress. Writers report only when they finish, two to three hours later, so watch their files instead. Every writer has a scratch folder and an output folder; the modification time of the newest file in each tells you who is working and who has stalled, without reading any transcript. Two hours into the run, 17 of the 20 first-wave chapters already had sketches on disk, which meant their research was largely done and drafting had started.

# who is alive: newest file per writer, from its scratch and output folders
for d in work/*/ sketches/*/; do
  printf '%-16s %5s files, last %s\n' "$(basename $d)" "$(find $d -type f | wc -l)" \
    "$(find $d -type f -printf '%TH:%TM\n' | sort | tail -1)"
done

Changing course. A message to a running writer is queued and delivered at its next tool call, together with any other queued messages. Two consequences follow. The writer acts on the combination of everything you sent, so decide the policy before you broadcast it: in this run three messages went out within two minutes (finish fast with short limits; correction, no limits but no new research; keep everything you have), and at least two writers had already produced condensed versions they then threw away. And a message is a request, not a stop: a writer partway through a figure finishes the figure first.

Budget. The cheapest lever is research. At 19:15 the instruction "no more web searches or fetches, no downloads, no further reading of sources beyond what you already have" cut the remaining work sharply: the five second-wave writers ran 49 to 67 minutes against two to three hours for the first wave. Independent review was planned (one reviewer per three chapters, re-checking math against scripts and library claims against dossiers) and was called off; the reviewer that had started was stopped before it changed anything. Calling off a technical review saves budget at a known risk. The newcomer read of step 13 is not optional in the same way, because nothing else in the method tests whether the book can be followed.

Restarts. The workspace restarted once, while the appendix writer was working. Everything on disk survived, and the writer resumed from its saved transcript; only work not yet written to disk had to be redone. Tell writers to write their chapter file early and update it, rather than assembling it in memory at the end. In Scroll-Linked Motion a restart lost one writer's transcript, so that writer could not be resumed at all; a fresh writer finished the chapter from the chapter itself, its review notes and the review, which worked because steps 13 and 14 keep them in files.

Careful. A writer's final report is not shown to the person who asked for the book. Relay what matters as each chapter lands: what it covers, what it found in the libraries' code, how many figures and sketches it has, and what it could not verify. In this run those per-chapter notes were where the most interesting findings surfaced first.

With one writer and a person reading along, the person's requests are a review, though not the newcomer read of step 13, since the person already knows the subject. While Allocators was being written and after its first draft, its reader asked for links to the original sources, more pseudocode and more depth on cost, more playgrounds, static diagrams of behaviour, step-by-step walkthroughs, step buttons and a timeline, and form controls in the house style. Each request is now a rule in steps 8 to 12 or a component in Part II, so that the next first draft starts with them.

15
### Build, publish and archive
One JSON file, one page, three zips.

The build reads the plan, every chapter and its sidecar, every sketch and the inventory, and writes book.json. It also generates Appendix A, the demo atlas, from the plan and from every lab:demo link it finds in the chapters, so the atlas lists not only where each demo is explained but every chapter that mentions it. The reader is one HTML template with the JSON inlined; the only external file is the KaTeX script, and the renderer falls back to showing TeX source if it is missing.

buildscripts/build.js, the demo atlaslines 47–61Copy
// Appendix A: the demo atlas, by the site's own sections
const sections = [];
for (const d of inv) { let s = sections.find((x) => x.title === d.section_title); if (!s) sections.push(s = { title: d.section_title, demos: [] }); s.demos.push(d); }
const chTitle = Object.fromEntries(plan.chapters.map((c) => [String(c.n), c.title]));
let atlas = `# Demo atlas\n\nEvery one of the ${inv.length} demos on [webdev.teknium.io](https://webdev.teknium.io), in the site's own ${sections.length} sections, with the chapter that explains its mathematics and the other chapters that use it. Click a demo for its library, links and install line; click a chapter number to read it.\n\n`;
sections.forEach((s, i) => {
  atlas += `## A.${i + 1} ${s.title.replace(/^[^\p{L}\p{N}]+/u, '')}\n\n${s.demos.length} demos.\n\n| demo | library | explained in | also in |\n|---|---|---|---|\n`;
  for (const d of s.demos) {
    const p = String(primaryOf[d.id]);
    const also = [...(mentions[d.id] || [])].filter((n) => n !== p).sort((a, b) => a - b);
    atlas += `| [${d.title.replace(/\|/g, '/')}](lab:demo?id=${d.id}) | ${d.lib.replace(/\|/g, '/')} | [${p}. ${chTitle[p]}](lab:book?ch=${p}) | ${also.map((n) => `[${n}](lab:book?ch=${n})`).join(' ') || '—'} |\n`;
  }
  atlas += '\n';
});
chapters.push({ n: 'A', slug: 'A-atlas', part: 'App', title: 'Demo atlas', about: `All ${inv.length} demos by site section, with the chapters that explain them.`, body: atlas, sketches: [], demos: [] });

The domain APIs appendix is the last piece of writing. One writer reads only the "Toward a reusable API" section of each chapter and reconciles them into one proposal. In this run it found that 75 of the 113 sketches paste in their own copy of the same helper functions, that eight smoothing functions from seven chapters are one approach(x, target, dt, τ), and that twelve names mean different things in different chapters. That is the list of work for the shared library the executable book will need.

Archives keep everything a later run or a later agent might want. The book archive holds chapters, sketches with their renders, figure renders, the harness, the reader and the scripts. The work archive holds each writer's scratch folder: figure generators, verification scripts, ports of library code, notes and drafts, with downloaded npm packages left out and listed by name and version. The transcript archive holds every writer's full session log, which is the only record of what each source said and how each number was checked.

Generators live in the book. Anything the book is built from belongs with the book, not only in a writer's scratch folder: a demo assembled from parts keeps its parts and the script that assembles it, code copied into several modules keeps the script that copies it, and a generated appendix keeps its generator and data. In Scroll-Linked Motion three of these were found in scratch folders about to be discarded, and its style guide now requires them in each chapter's own folders.

uncommon-math-book.zip         44 MB   chapters, sketches, figures, harness, reader, scripts, data
uncommon-math-work.zip         53 MB   26 scratch folders; 156 npm packages listed, not included
uncommon-math-transcripts.zip 144 MB   27 session logs (25 writers, 1 stopped reviewer, the appendix)

16
### Make it agent-ready
A proposal: the same files serve a reading agent that can run and look.

The next step for these books is an agent beside the text that can search the book, answer questions, run and edit sketches, look at what they draw, and accept a pasted image. The method above already produces most of what that agent needs, because every piece was made checkable by a program.

the agent needsthe book already has
passages to retrieve242 numbered sections, each a self-contained unit with a stable id like 11.3, averaging about 6,500 characters
ground truth for claimsdossiers with each demo's shaders and bundle, and transcripts recording which source supported which sentence
code it can runsketches with one contract, runnable headless by run.js, so the agent can render a frame to PNG and look at it
actionslab: links: open a demo, load a sketch with parameters, jump to a section
a way to compare an imagea pasted picture can be set beside sketch renders at chosen parameters, which turns "make it look like this" into a parameter search
a way to save worka preset is a sketch id plus a parameter object; an edited sketch is a new file under the same contract and the same checker

Two additions would make it complete: an index from every symbol and parameter name to the sections and sketches that use it, built at the same time as book.json; and the shared library from Appendix B, so that an agent editing one sketch edits the same smoothstep every other sketch uses.

17
### What we would do differently
Each row is something that happened in one of the four runs.

runwhat happeneddo this next time
Uncommon MathThe site header said 104 demos; the page had 195.Count from the raw HTML and match each section's own count before planning.
Uncommon MathWriters wrote 49,700 to 73,400 characters of prose against a 25,000 to 45,000 guide.Enforce length in the checker if it matters; otherwise state the real expectation.
Uncommon MathSome figures carried thousands of computed points, up to 120,000 characters of SVG per chapter.Cap points per figure in the checker; decimate dense curves to what 680 px can show.
Uncommon MathThree course corrections went out within two minutes; writers acted on all three.Decide the policy, then send one complete message.
Uncommon MathThe concurrency limit pushed five chapters into a second wave.Put the chapters that matter most in the first wave; give late ones a lighter brief.
Uncommon MathUnanswered permission prompts blocked some page fetches; writers fell back to raw HTTP or dropped the source.Pre-approve the domains writers will read, and keep the rule: cite only what was opened.
Uncommon MathWriters found real library bugs by porting code: a green channel read as blue, a blur that only moves in 4 px steps, a QR code drawn transposed.Keep "read the source, port it, compute" in the brief; it is where the book's original findings came from.
Uncommon MathWriters could not run the live demos in a browser, so some findings are "read from source, not observed".Give writers a headless browser with the demo pages, so a claim can be confirmed by rendering.
Uncommon MathA restart interrupted a writer that had not yet written its file.Write the chapter file early and keep it current.
Uncommon MathReview was dropped to save budget.Budget for one independent pass on the chapters whose claims are least checkable by script.
AllocatorsThe canvas was blurred on a high-density screen: it was stretched to fill its pane from a backing store of one pixel per CSS pixel.Size the backing store to the displayed width times the device pixel ratio, redraw on resize, and test at 2× in the browser.
AllocatorsThe source editor stopped painting highlighted code after it scrolled.Let the highlight layer extend past the editor's box and move with the text area; scroll the editor in the browser test.
AllocatorsAfter the first draft the person asked for more depth on each algorithm and its cost, more playgrounds, static diagrams of behaviour, walkthroughs, step buttons and a timeline.Make them rules: the method in full (step 9), the figure kinds (step 10), the playground kinds and the step convention (step 11), and the Kiln components.
AllocatorsThe person had to ask for links to the original sources.Link each method's source at first use (step 8), and check it.
AllocatorsA workload generator named ramp produced a plateau; only a figure of its inputs showed it.Draw the inputs, and describe every generator by what it measurably produces.
AllocatorsA change to the shared step counting moved numbers in several chapters, and some sentences were wrong when first written.Assert the numbers a reader reasons with in a check script that reruns on every build.
AllocatorsFigures of state over time reached 317 KB and 208 KB of SVG.Merge runs, merge rows, emit one path per class, and cap figure size in the checker.
AllocatorsThe appendix's link did nothing, because the router knew only numbered chapters.Click every link in every chapter, the preface and appendices included, in the browser test.
AllocatorsThe browser's own sliders, checkboxes and selects broke the reader's flat, square look.Style every form control in the design system, not only buttons (Kiln atoms).
Modern Compiler ConstructionChapters 1 and 2 passed every check and the author's own reread, and were published. A newcomer read then found 123 problems, the worst an undefined term, liveness, that five later passages depended on.Make the newcomer read mandatory for every chapter, before it is published, and run it in book order (step 13).
Modern Compiler ConstructionThe author loaded the textbook-authoring skill but skipped its second pass: review notes and a reread before revising.Load the skill in every brief and follow it to the end (step 8).
Modern Compiler ConstructionThe prerequisite graph and glossary rule existed in this handbook but were not run. Terms such as φ and SSA appeared in a table before their definitions.Run the term-order rule from the first draft. A use before the definition must point to it, as in (§1.3).
Modern Compiler ConstructionA figure showed only the output of a transformation, so names in the prose referred to an input the reader never saw.Show the input of every transformation before its output, and have later figures refer back to it.
Modern Compiler ConstructionOne paragraph narrated 36 steps of an algorithm and was the densest passage in the book.Print the step trace from the code that drives the stepper sketch, walk through it by step number, and add a figure of a few frames.
Scroll-Linked MotionThe first chapters carried a number every 15 to 30 words, mostly examples evaluated for their own sake.Teach with equations, code and working examples; a number only where it teaches (step 8).
Scroll-Linked MotionWriters asserted every digit in the prose, and checks that read the reader's source broke whenever the reader was fixed.Assert what a reader reasons with, and never read the toolchain from a chapter's check (step 12).
Scroll-Linked MotionThe full browser matrix ran in every writing loop: 5 to 10 minutes a run, over 100 images a chapter.Two tiers: a quick one per finished pass, the full one at release (step 12).
Scroll-Linked MotionFrame budgets measured on a machine shared by four writers varied by 5 ms between runs, and writers trimmed scenes to beat the noise.Measure performance once, at release, best of three, on a quiet machine; check the cause statically while writing (step 12).
Scroll-Linked MotionNewcomer reads returned 38 to 48 findings a chapter, three quarters of them low, and writers fixed nearly all of them.Cap low findings at ten and triage the revision (step 13).
Scroll-Linked MotionA technical review returned 19 findings, most of them rounding, versions and edge cases.Brief the reviewer on what not to report (step 13).
Scroll-Linked MotionFrom Chapter 4 on, most medium findings were disagreements between chapters: the sign of a turn, a phone's size, a minimum hold, a word.Keep a conventions table in the style guide and add a row for every disagreement (step 6).
Scroll-Linked MotionQuaternions and perspective were planned into Chapter 3 for a reader with school algebra, and moved after drafting.Plan each chapter's mathematics against the reader profile (step 5).
Scroll-Linked MotionTwo chapters drafted in parallel each rebuilt the running project's hero.Name an owner for every shared artifact; each layer starts from the previous chapter's version (step 7).
Scroll-Linked MotionA restart lost a writer's transcript.Keep notes and reviews in files, so that a fresh writer can finish (step 14).
Scroll-Linked MotionThe reader lost the reader's place on a resize and let focus land under the pinned figure; only the shipping chapter's tests found it.Test resize, rotation, the phone toolbar, the back-forward cache and Tab in both directions (step 12).
Scroll-Linked MotionGenerators for three demos and an appendix lived only in scratch folders.Keep every generator in the book's folders (step 15).

II
## Kiln design system
The visual system of the reader and of every figure in the book, from tokens to the full reader shell. Each specimen below is live markup using the same stylesheet as the reader; flip any specimen between light and dark with its own switch, and copy its source.

### Principles
Seven decisions every component follows.

Kiln is the look of the user's Form Skate Workbench: Swiss in spirit, built for reading technical material for a long time without fatigue. Seven decisions define it, and every component below follows from them.

One ground, one ink, one accent. The page is white (or near-black in dark mode), text is ink, and there is a single red. Panels are separated by 1 px rules, not by tinted backgrounds; the one tint, --fill, marks code, callouts and hover rows.
Red has four jobs and no others. It marks errors, the current selection or item, links into the bench (the ▸ after a lab: link), and in a figure the one curve or point the caption is about. A red that decorates dilutes the four that inform.
Arial in two weights, monospace for code. Hierarchy comes from size, weight and rules, never from typeface changes or colour. Uppercase labels at 10.5 px with 0.06 em tracking name things without competing with headings.
Square, flat, ruled. No border radius, no shadows, no gradients in the interface. A heading is introduced by a 1 px ink rule above it; a frame is a 1 px hairline.
Dense where you operate, measured where you read. Interface text is 12 px; reading text is 13.5 px at 1.65 line height on a 76-character measure.
Everything is a token. Components and figures name roles (--ink, mut, acc) rather than colours, so a theme change is a change of token values and nothing else.
Numbers line up. Anything that counts, measures or times uses tabular figures.

### Colour tokens
Eleven roles, each defined once for light and once for dark.

Each swatch shows the light value on the left and the dark value on the right, the token's job, and its contrast against the colour it is normally read on, computed from the stylesheet when this page was built. The tokens are declared on :root for light, redefined under prefers-color-scheme: dark and under [data-theme="dark"], and repeated on .th-light and .th-dark classes so that one element (a specimen stage, or this page's body) can be pinned to a theme.

      --bgGround · #ffffff / #1a1a1a
Page and panel background. The only surface colour; panels are separated by rules, not tints.
contrast with --ink: 17.40 light, 15.55 dark

      --fillFill · #f6f6f6 / #222222
Inline code, callout ground, hover rows, the sketch stage.
contrast with --ink: 16.10 light, 14.21 dark

      --fill-2Fill 2 · #e6e6e6 / #3a3a3a
Second tone in figures (f-fill2): shaded regions, bars behind bars.
contrast with --ink: 13.94 light, 10.16 dark

      --inkInk · #1a1a1a / #f2f2f2
Text, rules under headings, primary buttons, figure strokes.
contrast with --bg: 17.40 light, 15.55 dark

      --ink-2Ink 2 · #737373 / #9a9a9a
Secondary text: leads, captions, labels, axis ticks, metadata.
contrast with --bg: 4.74 light, 6.19 dark

      --accentAccent · #e2001a / #ff3b4a
Errors, selection, links into the bench (▸), the current item, the one curve that matters.
contrast with --bg: 4.94 light, 4.95 dark

      --hairHair · #d6d6d6 / #3d3d3d
Borders of controls and frames; 1 px.

      --ruleRule · #ededed / #2a2a2a
Row separators inside lists, tables and parameter panels.

      --code-bgCode ground · #fbfbfb / #1d1d1d
Code blocks, fields, the editor.
contrast with --ink: 16.82 light, 15.06 dark

      --selSelection · rgba(226, 0, 26, 0.10) / rgba(255, 59, 74, 0.16)
Try-it callouts, text selection, error lines, the accented figure fill (f-sel).

      --sheetSheet · #ffffff / #f4f4f4
Canvas behind a sketch. Stays near white in dark mode because sketches draw ink on paper.

Careful. Two pairs fall below the 4.5 : 1 that body text needs. Secondary ink on the fill tint is 4.39 : 1 in light mode, so captions and labels belong on the ground, not inside callouts or code panels. Code comments (--tok-com) are 2.44 : 1 in light mode on purpose, so they recede behind the code; if comments carry essential content, as they do in sketch headers, darken them to #8a8a8a, which reaches 3.4 : 1.

:root { --bg: #ffffff; --ink: #1a1a1a; --ink-2: #737373; --accent: #e2001a; /* … every token, light */ }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg: #1a1a1a; --ink: #f2f2f2; /* … */ color-scheme: dark; } }
:root[data-theme="dark"] { --bg: #1a1a1a; --ink: #f2f2f2; /* … the same dark values */ color-scheme: dark; }
.th-dark { /* the same dark values again, for one element */ }
body { background: var(--bg); color: var(--ink); }

### Type
One family in two weights; size and rules make the hierarchy.

--fs-xl 30px · 700
Handbook and part titles
Damped springs settle in 2π/ω

--fs-h1 26px · 700
Chapter title
Damped springs settle in 2π/ω

--fs-l 18px · 700
Demo and handbook section titles
Damped springs settle in 2π/ω

--fs-h2 16px · 700
Chapter section, 1 px ink rule above
Damped springs settle in 2π/ω

--fs-body 13.5px · 400
Running text in a chapter, 1.65 line height, 76ch measure
Damped springs settle in 2π/ω

--fs-m 13px · 400
Tabs, notes, demo panel text
Damped springs settle in 2π/ω

--fs-s 12px · 400
UI text, buttons, captions, contents
Damped springs settle in 2π/ω

--fs-xs 10.5px · 400, caps
Eyebrows, part labels, figure labels
Damped springs settle in 2π/ω

--code 11.5–12px
Code blocks 11.5/1.55; editor 12/18
Damped springs settle in 2π/ω

--display and --mono are both Arial (the name --mono is inherited from the workbench, where it once was a monospace); --code is the platform monospace. Headings get text-wrap: balance. Chapter and section titles are set in sentence case. Uppercase is reserved for 10.5 px labels: eyebrows, part names, figure panel labels and table headers in figures.

### Space, rules and shape
A 4 px base, three line weights, no radius.

--sp-1 · 4px
--sp-2 · 8px
--sp-3 · 12px
--sp-4 · 16px
--sp-5 · 24px
--sp-6 · 32px
--sp-7 · 48px

elementrule
control border (button, field, segmented control, frame)1 px --hair
row separator (lists, tables, parameter rows)1 px --rule
above a chapter section heading1 px --ink, 12 px above the text
under a table header1 px --ink
part opener in this handbook3 px --ink
callout2 px left border: ink (note), accent (try it), dashed (careful)
link into the bench1.5 px accent underline, 3 px offset, then a red ▸
cornersborder-radius: 0 everywhere, including fields and buttons
elevationnone: no shadows; menus and sheets are framed by a 1 px ink border

Spacing between siblings comes from gap on flex and grid containers. Inside the reader, paragraph rhythm is margin: 0 0 10px and section headings sit 32 px below the previous block.

### Code colours
Monochrome with one red: the arrow and custom properties.

tokenlightdarkcontrast on code groundmarks
--tok-key#1a1a1a#f2f2f216.82 / 15.06keywords (bold)
--tok-str#6b6b6b#a6a6a65.15 / 6.92strings
--tok-num#1a1a1a#f2f2f216.82 / 15.06numbers
--tok-expr#e2001a#ff3b4a4.78 / 4.80the arrow =>, custom properties (bold)
--tok-com#a3a3a3#6e6e6e2.44 / 3.31comments (italic)
--tok-punc#a3a3a3#6e6e6e2.44 / 3.31punctuation and operators

// the highlighter colours four kinds of token; keywords are bold ink, and the only red is the arrow
const smoothstep = (e0, e1, x) => { const s = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return s * s * (3 - 2 * s); };

### Figure vocabulary
Sixteen classes; the only way a figure gets colour.

foundationEvery class on one sheetsvg classesPageLightDark

strokes
ink
mut
acc
hair
ink dash
ink dot
marker in defs
fills
f-ink
f-mut
f-acc
f-fill
f-fill2
f-sel acc
f-paper
text and points
plain text is ink
mut: secondary labels, ticks
acc: the one that matters
it: variables, x, ω, θ
b: names of things
lbl: panel labels

filled, open, accent

      HTMLCopy<figure class="fig" style="margin:0;padding:14px 16px"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 230" font-size="11" class="figsvg" style="max-width:680px">
<defs><marker id="voc-ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker></defs>
<text x="20" y="24" class="lbl mut">strokes</text>
<line x1="20" y1="44" x2="120" y2="44" class="ink" stroke-width="1.6"/><text x="130" y="48">ink</text>
<line x1="20" y1="64" x2="120" y2="64" class="mut" stroke-width="1"/><text x="130" y="68" class="mut">mut</text>
<line x1="20" y1="84" x2="120" y2="84" class="acc" stroke-width="1.6"/><text x="130" y="88" class="acc">acc</text>
<line x1="20" y1="104" x2="120" y2="104" class="hair" stroke-width="1"/><text x="130" y="108" class="mut">hair</text>
<line x1="20" y1="124" x2="120" y2="124" class="ink dash" stroke-width="1"/><text x="130" y="128">ink dash</text>
<line x1="20" y1="144" x2="120" y2="144" class="ink dot" stroke-width="1"/><text x="130" y="148">ink dot</text>
<line x1="20" y1="170" x2="118" y2="170" class="ink" stroke-width="1" marker-end="url(#voc-ar)"/><text x="130" y="174">marker in defs</text>
<text x="250" y="24" class="lbl mut">fills</text>
<rect x="250" y="34" width="40" height="22" class="f-ink"/><text x="298" y="49">f-ink</text>
<rect x="250" y="62" width="40" height="22" class="f-mut"/><text x="298" y="77">f-mut</text>
<rect x="250" y="90" width="40" height="22" class="f-acc"/><text x="298" y="105" class="acc">f-acc</text>
<rect x="250" y="118" width="40" height="22" class="f-fill" stroke="currentColor" stroke-width="0.8"/><text x="298" y="133">f-fill</text>
<rect x="250" y="146" width="40" height="22" class="f-fill2" stroke="currentColor" stroke-width="0.8"/><text x="298" y="161">f-fill2</text>
<rect x="250" y="174" width="40" height="22" class="f-sel acc" stroke-width="1"/><text x="298" y="189">f-sel acc</text>
<rect x="250" y="202" width="40" height="22" class="f-paper" stroke="currentColor" stroke-width="0.8"/><text x="298" y="217">f-paper</text>
<text x="420" y="24" class="lbl mut">text and points</text>
<text x="420" y="48">plain text is ink</text>
<text x="420" y="70" class="mut">mut: secondary labels, ticks</text>
<text x="420" y="92" class="acc">acc: the one that matters</text>
<text x="420" y="114" class="it">it: variables, x, ω, θ</text>
<text x="420" y="136" class="b">b: names of things</text>
<text x="420" y="158" class="lbl mut">lbl: panel labels</text>
<circle cx="430" cy="190" r="4" class="f-ink"/><circle cx="450" cy="190" r="4" class="f-paper" stroke="currentColor"/><circle cx="470" cy="190" r="4" class="f-acc"/>
<text x="484" y="194" class="mut">filled, open, accent</text>
</svg></figure>

      Strokes: ink, mut, acc, hair, combined with dash (4 3) or dot (1 3). Set stroke-width explicitly: 1.6 for the subject, 1 for construction lines, 0.6–0.8 for frames.
Fills: f-ink, f-mut, f-acc, f-fill, f-fill2, f-paper (an opaque hole in the ground colour, for open points and label backing), f-sel (pale accent for highlighted regions).
Text is ink by default; class="mut" or class="acc" recolours it, it sets variables, b names things, lbl makes a small uppercase panel label.
stroke="currentColor" and fill="none" are allowed and follow the theme. Hex colours are not, and the checker warns on them.
Root element: <svg viewBox="0 0 680 H" font-size="11"> with no width or height. Ids are namespaced per figure by the renderer, so two figures may both define #arrow.

### Atoms
The smallest parts: controls, labels and marks.

atomButtons.btn · .primary · .on · .danger · .smPageLightDark
      Restart
Run
Source
Discard edits
Copy
Revert

      HTMLCopy<button class="btn">Restart</button>
<button class="btn primary">Run</button>
<button class="btn on">Source</button>
<button class="btn danger">Discard edits</button>
<button class="btn sm">Copy</button>
<button class="btn" disabled>Revert</button>

      Do label a button with what happens: "Run", "Revert", "Copy". The result is reported next to it ("Copied").
Do use .primary for the one action a panel exists for (Run, on the bench), and .on for a pressed toggle.
Don't use .danger for anything that is not destructive; red is reserved.

atomSegmented control.seg · .seg.smPageLightDark
      AutoLightDark
PageLightDark

      HTMLCopy<span class="seg" role="group" aria-label="Theme"><button class="on">Auto</button><button>Light</button><button>Dark</button></span>
<span class="seg sm" role="group" aria-label="View"><button>Page</button><button class="on">Light</button><button>Dark</button></span>

      One choice among two to five. The selected segment is inverted (ink ground, ground text). This page's theme switch and every specimen's theme flip are segmented controls.

atomToggle.tog · .tog.onPageLightDark
      ShadowsTrailGrid

      HTMLCopy<button class="tog on">Shadows</button><button class="tog">Trail</button><button class="tog on">Grid</button>

      An independent on/off, shown as a 9 px square that fills when on. Use it for overlays and options that combine; use a segmented control when the options exclude each other.

atomStatus pill.pill · .pill.badPageLightDark
      25chapters
113sketches run
2errors

      HTMLCopy<span class="pill"><b>25</b><span>chapters</span></span>
<span class="pill"><b>113</b><span>sketches run</span></span>
<span class="pill bad"><b>2</b><span>errors</span></span>

      A count with its unit, in tabular figures. The bad variant turns border and text red and is the only red in a toolbar.

atomChips and labels.chip · .eyebrow · .pcode · .kbd · .statPageLightDark
      reactwebglshaderprimary
Chapter 11 · Part III · Image and colour

11
Ctrl + Enter
t 1.7 s · 2.5 ms/frame
stopped on an error

      HTMLCopy<span class="chip">react</span><span class="chip">webgl</span><span class="chip">shader</span><span class="chip acc">primary</span>
<p class="eyebrow"><b>Chapter 11</b> · Part III · Image and colour</p>
<span class="pcode">11</span>
<span><span class="kbd">Ctrl</span> + <span class="kbd">Enter</span></span>
<span class="stat">t 1.7 s · 2.5 ms/frame</span>
<span class="bad">stopped on an error</span>

      Chips are metadata (framework, tags, ids), never buttons.
The eyebrow names where you are: the bold red part is the chapter, the rest is its part.
.pcode is a chapter or section number in a bar; .stat is live measurement text.

atomFields.fieldPageLightDark

Dither lab · 11-ditherBayer ramp

      HTMLCopy<input class="field" type="search" placeholder="Search the book" style="max-width:260px" aria-label="Search the book">
<select class="field" aria-label="Sketch"><option>Dither lab · 11-dither</option><option>Bayer ramp</option></select>

      Square, --code-bg ground, hairline border that turns ink on focus. Placeholders say what to type, never instructions.

#### Inline atoms, as a writer writes them

MarkdownCopy
A **term** is bold where it is defined; *emphasis* is italic; `identifiers` are code. Inline math sits in the sentence, $\omega_n = \sqrt{k/m}$. A link into the bench, [the dither lab](lab:sketch?id=11-dither/dither-lab), carries a red ▸; a link to a demo, [Paper's dithering](lab:demo?id=paper-shaders-dithering), opens the live demo; a link out, [the KaTeX docs](https://katex.org), is underlined in grey.

Rendered
A term is bold where it is defined; emphasis is italic; identifiers are code. Inline math sits in the sentence, ωn=k/m\omega_n = \sqrt{k/m}. A link into the bench, the dither lab, carries a red ▸; a link to a demo, Paper's dithering, opens the live demo; a link out, the KaTeX docs, is underlined in grey.

atomRange, checkbox and select.prow input · .prow selectPageLightDark
      stiffness320

show slopes

inputrandomsortedreversed

      HTMLCopy<div class="prow"><label for="sp-r1">stiffness</label><output>320</output><input id="sp-r1" type="range" min="50" max="800" step="10" value="320"></div>
<div class="prow"><label for="sp-c1">show slopes</label><input id="sp-c1" type="checkbox" checked></div>
<div class="prow"><label for="sp-s1">input</label><select id="sp-s1"><option>random</option><option>sorted</option><option>reversed</option></select></div>

      Do draw every form control from the tokens: a 10 px track ruled in ink and filled in ink up to the value, a 10 × 22 block thumb that turns red while it is dragged, a square checkbox that fills with a square, and a square select with a drawn triangle. The browser's own controls bring radii, gradients and system colours that no token reaches.
Do set the track's fill from the value (the --pct property) on every change, including changes made by code, such as the timeline moving a step slider.
Don't style a control for one engine only: WebKit and Firefox name the track and thumb differently, and each needs its own rules.

### Molecules
Atoms combined into the reusable units of a chapter and of the bench.

#### Callouts

Markdown: three callouts and a noteCopy
> **Try it.** Open [the spring explorer](lab:sketch?id=17-springs/spring-explorer), set stiffness 320, damping 14, mass 0.8, then drop `hz` to 15 and watch the red curve diverge.

> **Exercise.** Show that the overshoot of an underdamped spring is $\exp(-\pi\zeta/\sqrt{1-\zeta^2})$. Hint: the velocity is zero again at $\omega_d t = \pi$.

> **Careful.** GLSL's `smoothstep` is undefined for `edge0 >= edge1`.

> A blockquote that starts with no keyword is a plain note.

Rendered
Try it. Open the spring explorer, set stiffness 320, damping 14, mass 0.8, then drop hz to 15 and watch the red curve diverge.

Exercise. Show that the overshoot of an underdamped spring is exp⁡(−πζ/1−ζ2)\exp(-\pi\zeta/\sqrt{1-\zeta^2}). Hint: the velocity is zero again at ωdt=π\omega_d t = \pi.

Careful. GLSL's smoothstep is undefined for edge0 >= edge1.

A blockquote that starts with no keyword is a plain note.

The callout's class comes from its first bold word: Try it (red rule, pale red ground) always links a sketch and says what to change and what to watch; Exercise (framed) asks a question and gives the shape of the answer; Careful (dashed rule) names a trap, usually a convention. Use them sparingly: the book averages about five Try it, three Exercise and two or three Careful per chapter.

#### Code, math and tables

MarkdownCopy
The **damping ratio** compares the damper with critical damping:

$$ \zeta = \frac{c}{2\sqrt{km}}, \qquad M_p = \exp\Bigl(-\frac{\pi\zeta}{\sqrt{1-\zeta^2}}\Bigr). $$

```js
const zeta = c / (2 * Math.sqrt(k * m));       // 14 / (2 · √(320 · 0.8)) = 0.4375
const overshoot = Math.exp(-Math.PI * zeta / Math.sqrt(1 - zeta * zeta)); // 0.217
```

| ζ | overshoot |
|---:|---:|
| 0.3 | 37 % |
| 0.4375 | 21.7 % |
| 0.82 | 1.1 % |

Rendered
The damping ratio compares the damper with critical damping:

ζ=c2km,Mp=exp⁡(−πζ1−ζ2). \zeta = \frac{c}{2\sqrt{km}}, \qquad M_p = \exp\Bigl(-\frac{\pi\zeta}{\sqrt{1-\zeta^2}}\Bigr). 

const zeta = c / (2 * Math.sqrt(k * m));       // 14 / (2 · √(320 · 0.8)) = 0.4375
const overshoot = Math.exp(-Math.PI * zeta / Math.sqrt(1 - zeta * zeta)); // 0.217

ζovershoot
0.337 %
0.437521.7 %
0.821.1 %

#### Figure with caption

MarkdownCopy
```svg
<svg viewBox="0 0 680 120" font-size="11">
<line x1="40" y1="90" x2="640" y2="90" class="mut" stroke-width="1"/>
<path d="M40,90 C200,90 240,20 340,20 S480,90 640,90" fill="none" class="acc" stroke-width="1.6"/>
<circle cx="340" cy="20" r="3" class="f-acc"/><text x="350" y="24" class="acc">peak</text>
<text x="40" y="108" class="mut" font-size="10">0</text><text x="640" y="108" text-anchor="end" class="mut" font-size="10">1</text>
</svg>
```

**Figure S.2.** A caption starts with its number in bold, says what is drawn, and then what to look at: here, the peak (red) sits at the midpoint.

Rendered

peak
01
Figure S.2. A caption starts with its number in bold, says what is drawn, and then what to look at: here, the peak (red) sits at the midpoint.

moleculeChapter header.eyebrow + h1 + lead + .tocPageLightDark

Chapter 17 · Part V · Dynamics

# Springs, inertia and physical UI

Interfaces use springs instead of fixed-duration tweens because a spring can be interrupted without a jump in velocity. This chapter derives the damped oscillator once, converts between the three parameter sets libraries use, and builds throws, rubber bands and magnification from it.

17.1 Why interfaces use springs17.2 One oscillator, three parameter sets17.3 Evaluating a spring per frame17.4 Retargeting and followers

      HTMLCopy<article class="doc" style="padding:0">
<p class="eyebrow"><b>Chapter 17</b> · Part V · Dynamics</p>
<h1>Springs, inertia and physical UI</h1>
<p>Interfaces use springs instead of fixed-duration tweens because a spring can be interrupted without a jump in velocity. This chapter derives the damped oscillator once, converts between the three parameter sets libraries use, and builds throws, rubber bands and magnification from it.</p>
<nav class="toc"><a href="#ds-molecules">17.1 Why interfaces use springs</a><a href="#ds-molecules">17.2 One oscillator, three parameter sets</a><a href="#ds-molecules">17.3 Evaluating a spring per frame</a><a href="#ds-molecules">17.4 Retargeting and followers</a></nav>
</article>

      The renderer builds the section list automatically from the ## headings when a chapter has three or more. The eyebrow is added by the reader, not written in the markdown.

moleculeParameter rows.prowPageLightDark

stiffness320

matrixbayer4bayer8

show slopes

ink

      HTMLCopy<div style="max-width:300px;border:1px solid var(--hair)">
<div class="prow"><label for="pr-1">stiffness</label><output>320</output><input id="pr-1" type="range" min="10" max="1000" value="320"></div>
<div class="prow"><label for="pr-2">matrix</label><select id="pr-2"><option>bayer4</option><option>bayer8</option></select></div>
<div class="prow"><label for="pr-3">show slopes</label><input id="pr-3" type="checkbox" checked></div>
<div class="prow"><label for="pr-4">ink</label><input id="pr-4" type="color" value="#e2001a"></div>
</div>

      Generated from a sketch's meta.params: a range shows its value in bold tabular figures above a full-width slider; options become a select; booleans a checkbox; hex strings a colour picker.

moleculeBench toolbar.btoolsPageLightDark
      PauseRestartRunRevertt 1.6 s · 2.2 ms/frame

      HTMLCopy<div class="btools" style="border:1px solid var(--hair);width:100%"><button class="btn sm">Pause</button><button class="btn sm">Restart</button><button class="btn sm primary">Run</button><button class="btn sm" disabled>Revert</button><span class="stat">t 1.6 s · 2.2 ms/frame</span></div>

      Play state, restart, then the source actions. The measurement on the right is what tells a reader a sketch is slow; it switches to "redrawn 4×/s" above 40 ms per frame.

moleculeCode editor.ed · .gutter · .codePageLightDark
      1
2
3
4
5

// a sketch's draw function
exports.draw = (ctx, { w, h, t }) => {
  ctx.fillRect(0, 0, w, hh);
};

hh is not defined (line 3)

      HTMLCopy<div class="ed" style="height:190px;border-bottom:0"><div class="gutter"><div class="gutter-in"><div>1</div><div>2</div><div class="err">3</div><div>4</div><div>5</div></div></div><div class="code"><pre><span class="tk-c">// a sketch's draw function</span>
<span class="tk-k">exports</span><span class="tk-p">.</span>draw <span class="tk-p">=</span> <span class="tk-p">(</span>ctx<span class="tk-p">,</span> <span class="tk-p">{</span> w<span class="tk-p">,</span> h<span class="tk-p">,</span> t <span class="tk-p">})</span> <span class="tk-e">=&gt;</span> <span class="tk-p">{</span>
<span class="err-line">  ctx<span class="tk-p">.</span>fillRect<span class="tk-p">(</span><span class="tk-n">0</span><span class="tk-p">,</span> <span class="tk-n">0</span><span class="tk-p">,</span> w<span class="tk-p">,</span> hh<span class="tk-p">);</span></span>
<span class="tk-p">};</span>
</pre></div></div>
<div class="efoot" style="border-top:1px solid var(--rule)"><span class="bad">hh is not defined (line 3)</span></div>

      A transparent textarea over a highlighted pre, scrolled together; the caret is red. An error marks its line in the gutter and with a pale red band, and the message names the line.

moleculeContents entries.part · .citem · .citem.on · .hitsPageLightDark

IIIImage and colour

10Colour, blending and palettesLinear light and sRGB, Oklab, blend modes, gradients.
11Quantization, dithering and halftone 14Bayer matrices, blue noise, error diffusion, CMYK screens.
12Text-mode graphicsGlyph ramps, braille, terminals.

      HTMLCopy<div style="max-width:300px;border:1px solid var(--hair)">
<div class="part"><b>III</b>Image and colour</div>
<button class="citem"><span class="n">10</span><span>Colour, blending and palettes</span><small>Linear light and sRGB, Oklab, blend modes, gradients.</small></button>
<button class="citem on"><span class="n">11</span><span>Quantization, dithering and halftone <span class="hits">14</span></span><small>Bayer matrices, blue noise, error diffusion, CMYK screens.</small></button>
<button class="citem"><span class="n">12</span><span>Text-mode graphics</span><small>Glyph ramps, braille, terminals.</small></button>
</div>

      The current chapter has a 2 px red inset on its left and bold text. While searching, the red number counts matches in that chapter.

moleculeTabs and menu.ptabs · .menuPageLightDark
      SketchDemo

Fields and shapes
04Noise and procedural fields05Signed distance fieldsImage and colour
11Quantization, dithering and halftone

      HTMLCopy<div class="ptabs" style="border:1px solid var(--hair);max-width:360px"><button class="on">Sketch</button><button>Demo</button></div>
<div class="menu" style="max-width:300px"><div class="grp">Fields and shapes</div><button><span class="pcode">04</span>Noise and procedural fields</button><button><span class="pcode">05</span>Signed distance fields</button><div class="grp">Image and colour</div><button><span class="pcode">11</span>Quantization, dithering and halftone</button></div>

moleculePager.pagerPageLightDark
      Chapter 10Colour, blending and palettesChapter 12Text-mode graphics

      HTMLCopy<div class="pager" style="width:100%"><button><small>Chapter 10</small>Colour, blending and palettes</button><button class="next"><small>Chapter 12</small>Text-mode graphics</button></div>

moleculeTimeline.tl · .tl-r · .tl-kPageLightDark
      |◀◀ StepStep ▶▶|40 / 84

      HTMLCopy<div class="tl">
  <button class="btn sm" data-a="first">|◀</button><button class="btn sm" data-a="back">◀ Step</button>
  <button class="btn sm" data-a="fwd">Step ▶</button><button class="btn sm" data-a="last">▶|</button>
  <input type="range" class="tl-r" min="0" max="84" step="1" value="40" aria-label="timeline">
  <span class="tl-k">40 / 84</span>
</div>

      Do show the timeline only for a sketch that reports a sequence (env.tl), directly under its canvas, so the controls sit next to what they move.
Do pause when the reader steps or scrubs, and resume from the step shown when they press Play.
Do give it keys: ← and → step, Home and End jump to the ends, whenever the canvas has focus.
Don't add a timeline to continuous animation, such as a spring or a shader; Play, Pause and Restart are enough there.

moleculeWalkthroughfigure.walk · .walk-bar · .walk-dots · .walk-frame · .walk-capPageLightDark
      Binary search, one probe per stepPrevNext

190211262283324455476507538609621066117312831385148615lohitarget 73
1 / 5 Look for 73 in 16 numbers sorted in increasing order. Any index from lo = 0 to hi = 15 could hold it, so all 16 are candidates.

190211262283324455476507538609621066117312831385148615lohimidtarget 73
2 / 5 Probe 1: mid = ⌊(0 + 15) / 2⌋ = 7 holds 50, which is less than 73. Every index up to 7 holds a smaller number, so lo = 8, leaving 8 candidates.

190211262283324455476507538609621066117312831385148615lohimidtarget 73
3 / 5 Probe 2: mid = ⌊(8 + 15) / 2⌋ = 11 holds 66, which is less than 73. Every index up to 11 holds a smaller number, so lo = 12, leaving 4 candidates.

190211262283324455476507538609621066117312831385148615lohimidtarget 73
4 / 5 Probe 3: mid = ⌊(12 + 15) / 2⌋ = 13 holds 83, which is greater than 73. Every index from 13 holds a larger number, so hi = 12, leaving 1 candidate.

190211262283324455476507538609621066117312831385148615lohifoundtarget 73
5 / 5 Probe 4: mid = ⌊(12 + 12) / 2⌋ = 12 holds 73, the target. Found after 4 probes, where a scan from the left would have read 13 numbers. With 16 candidates no search needs more than 5 probes, because each probe halves the range and 16 halves to 1 in four steps.

Walkthrough 3.2. Binary search for 73 in 16 sorted numbers, generated by walks/bsearch.js from the search itself. Each probe compares the middle candidate with the target and discards the half that cannot hold it; discarded cells turn grey.

      HTMLCopy<figure class="fig walk" tabindex="0">
  <div class="walk-bar"><span class="walk-title">Binary search, one probe per step</span>
    <span class="walk-dots"><button class="on" data-w="go" data-i="0"></button><button data-w="go" data-i="1"></button>…</span>
    <button class="btn sm" data-w="prev" disabled>Prev</button><button class="btn sm" data-w="next">Next</button></div>
  <div class="walk-frames">
    <div class="walk-frame"></svg><p class="walk-cap"><span class="walk-k">1 / 5</span> Look for 73 …</p></div>
    <div class="walk-frame" hidden>…</div>
  </div>
  <figcaption><b>Walkthrough 3.2.</b> Binary search for 73 in 16 sorted numbers …</figcaption>
</figure>

      Do use a walkthrough when a few discrete steps carry the idea, and give every frame a caption that says what changed and why.
Do keep every frame the same size, so nothing on the page moves as the reader steps.
Do make it reachable from the keyboard: the figure takes focus, and ← and → step.
Don't use one for a long sequence. Past a dozen steps, a stepper sketch with a timeline is the right tool.

### Organisms
Whole regions of the reader.

organismApp bar.bar · .brand · .chapbtnPageLightDark
      Uncommon Math mathematics of webdev.teknium.io
11Quantization, dithering and halftone▾
AutoLightDark

      HTMLCopy<header class="bar"><div class="brand">Uncommon Math <i>mathematics of webdev.teknium.io</i></div><button class="chapbtn"><span class="pcode">11</span><span class="ptitle">Quantization, dithering and halftone</span><span class="caret">▾</span></button><div style="flex:1"></div><span class="seg sm"><button class="on">Auto</button><button>Light</button><button>Dark</button></span></header>

organismDemo panel.demoPageLightDark

  Paper Shaders · Dither, pixel & ASCII

## Live dithering shader

  Zero-dependency WebGL shaders for React or vanilla JS

  reactwebglshader

  npm i @paper-design/shaders-reactCopy

  Open the live demo ↗site ↗

  Apache-2.0 · v0.0.82

### In this book

  Chapter 11: Quantization, dithering and halftone (main)
Chapter 4: Noise and procedural fields

      HTMLCopy<div class="demo" style="max-width:420px">
  <span class="lib">Paper Shaders · Dither, pixel &amp; ASCII</span>
  <h2>Live dithering shader</h2>
  <p class="tag">Zero-dependency WebGL shaders for React or vanilla JS</p>
  <div class="tags"><span class="chip">react</span><span class="chip">webgl</span><span class="chip">shader</span></div>
  <div class="inst"><code>npm i @paper-design/shaders-react</code><button class="btn sm">Copy</button></div>
  <div class="links"><a class="btn primary" href="https://webdev.teknium.io/d/dither/demos/paper-shaders-dithering/" target="_blank" rel="noopener">Open the live demo ↗</a><a class="btn" href="https://shaders.paper.design/dithering" target="_blank" rel="noopener">site ↗</a></div>
  <p class="tag">Apache-2.0 · v0.0.82</p>
  <h3>In this book</h3>
  <ul><li><button>Chapter 11: Quantization, dithering and halftone</button> <span class="tag">(main)</span></li><li><button>Chapter 4: Noise and procedural fields</button></li></ul>
</div>

      What a lab:demo link opens. The chapter that owns the demo's explanation is marked "(main)"; the others are every chapter that links to it, collected at build time.

#### Bench, embedded

The bench is the organism that makes the book executable: header with the sketch's own description, the canvas stage on the --fill ground, the toolbar, the parameter rows, and an editor that opens on demand. This one runs the Win98 bevel sketch from Chapter 25, which is itself about drawing interface chrome with stacked rules.

Four rules keep the bench usable on every screen. The first three were each broken once (step 16).

The canvas's backing store is its displayed size times the device pixel ratio. A canvas stretched to fill a wide pane from a small backing store is blurred on every high-density screen. Size it with a ResizeObserver and redraw when it changes, while sketches keep drawing in their own coordinates through one transform.
The editor's highlighted layer is not clipped to the editor's box. The text area scrolls and the layer under it moves by the same amount, so the layer must be as large as its content, not as large as the box.
Panes never grow wider than the screen. Grid columns are minmax(0, 1fr) and panes have min-width: 0, so a wide table or figure scrolls inside its pane instead of pushing the page sideways.
A sketch that reports a sequence gets the timeline under its canvas (Molecules); the insertion-sort bench in step 11 shows it working.

### Templates
The reader shell, and how it changes with width.

templateReader, desktopbar + contents + doc + benchPageLightDark

  Uncommon Math mathematics of webdev.teknium.io
17Springs, inertia and physical UI▾

      VDynamics

      17Springs, inertia and physical UIDamped oscillators, throws, rubber bands, magnification.
      18Particles, rigid bodies and agentsIntegrators, emitters, flocking, SAT, impulses.
      19Fluids, waves and feedback loopsStable fluids, flowmaps, wave equation, feedback.
      VIMarks and type

      20Strokes, ink and hand-drawn renderingRough.js, perfect-freehand, watercolour, plotters.

    Chapter 17 · Part V · Dynamics

# Springs, inertia and physical UI
Interfaces use springs instead of fixed-duration tweens because a spring can be interrupted without a jump in velocity.

## 17.2 One oscillator, three parameter sets
A mass m on a spring of stiffness k with damper c obeys mẍ + cẋ + kx = 0. Two combinations of the three constants are all that matter: the natural frequency and the damping ratio.
Try it. Open the spring explorer and set damping to 0.

    SketchDemo
Stiffness, damping and mass converted to ω, ζ, duration and bounce, with exact and per-frame step responses.

PauseRestartRunt 1.2 s · 2 ms/frame
stiffness320
damping14

      Three panes: contents (250 px), the chapter (flexible, 76ch measure), the bench (42 %, at least 380 px). Below 1180 px the contents move into the chapter menu in the bar. Below 760 px the bench becomes a bottom sheet covering 78 % of the height, opened from a Bench button, and the side gutter becomes max(16px, env(safe-area-inset-left)).

widthcontentschapterbench
above 1180 pxleft rail, 250 pxmiddle, 76chright, 42 % (min 380 px)
760 to 1180 pxin the chapter menuleftright, 44 % (min 360 px)
below 760 pxin the chapter menufull width, 16 px guttersbottom sheet, 78 % high, opened with Bench

### Component inventory
Every class the reader uses, by layer.

componentlayerclasseswhere it appears
Buttonatom.btn .primary .on .danger .smtoolbars, demo panel, pager
Icon buttonatom.ibtnbar actions
Segmented controlatom.seg .seg.smtheme switch, view switches
Toggleatom.tog .tog.onoverlays and options
Status pillatom.pill .pill.badcounts in toolbars
Chipatom.chip .chip.accdemo tags, sketch ids
Eyebrow, code, key, statatom.eyebrow .pcode .kbd .stat .badheaders, bars, footers
Fieldatom.fieldsearch, selects
Range, checkbox, selectatom.prow input .prow selectbench parameters, timeline
Figure classesfoundationink mut acc hair f-* dash dot lbl it bevery figure
Calloutmolecule.callout .try .exercise .caveatchapters
Code blockmoleculepre.src .tk-*chapters, specimens
Math blockmolecule.mathblockchapters
Figuremoleculefigure.fig svg.figsvg figcaptionchapters
Walkthroughmoleculefigure.walk .walk-bar .walk-frame .walk-capchapters
Tablemolecule.tablewrap-x tablechapters
Chapter headermolecule.eyebrow h1 .tocchapter top
Parameter rowmolecule.prowbench
Bench toolbarmolecule.btoolsbench
Timelinemolecule.tl .tl-r .tl-kbench, for sketches that report a sequence
Editormolecule.ed .gutter .code .err-line .efootbench
Contents entrymolecule.part .citem .hitscontents rail, menu
Tabs, menu, pagermolecule.ptabs .menu .pagerbench, bar, chapter end
App barorganism.bar .brand .chapbtnreader top
Chapter documentorganism.docreader middle
Benchorganism.bhead .stage .btools .params .edreader right
Demo panelorganism.demoreader right
Reader shelltemplate#work with three .panethe page

III
## Examples
Working material to copy from: a complete chapter in the dialect, the book's sketches running live, its figures, a figure lab and a markdown playground that both run the checker as you type, a prose clinic, the briefs we used, and checklists.

### A complete chapter
Every part of the shape in about 11,000 characters. Switch between the result and its source.

This chapter was written for the handbook to show the whole skeleton at a size you can read in ten minutes: a lead with a real number, foundation sections with worked values, a computed figure, both kinds of math, a table, all three callouts, links of all three kinds, the API section and the three closing sections. Its numbers were checked with a script, and its two sketches are in the gallery below. The same file is the first sample in the markdown playground, where you can edit it and watch the checker respond.

RenderedMarkdown sourceCopy

# Smoothstep and the fade curve

Two polynomials do most of the smoothing in the demos on webdev.teknium.io: 58 of the 76 demos whose bundles contain shader code call smoothstep, 490 times in all. This chapter derives smoothstep from four conditions, shows why noise and displaced surfaces need its fifth-degree relative, and reduces both to five functions a library can share. Afterwards you will be able to choose between the clamp, smoothstep and smootherstep by asking which derivative must be continuous, and to read a shader's smoothstep(e0, e1, x) as a statement about pixels.

S.1 Ramps: lerp, inverse lerp and clampS.2 Smoothstep from four conditionsS.3 Why noise uses the quinticS.4 Smoothstep as an antialiasing edgeS.5 Toward a reusable APIDemos in this chapterKey pointsFurther reading

## S.1 Ramps: lerp, inverse lerp and clamp

Three maps come first, because smoothstep is built from them. Linear interpolation goes from a parameter to a value, lerp⁡(a,b,t)=a+(b−a) t\operatorname{lerp}(a, b, t) = a + (b - a)\,t. Inverse linear interpolation goes back, from a value to the parameter that produces it:

s=x−e0e1−e0. s = \frac{x - e_0}{e_1 - e_0} . 

The clamp limits ss to [0,1][0, 1]. With edges e0=0.2e_0 = 0.2 and e1=0.8e_1 = 0.8, the input x=0.35x = 0.35 gives s=0.15/0.6=0.25s = 0.15/0.6 = 0.25, and any xx below 0.2 gives 0.

The clamped ramp is continuous, but its slope is not. Inside the edges the slope is 1/(e1−e0)=1.6671/(e_1 - e_0) = 1.667; outside it is 0. An object moved by this ramp starts at full speed with no acceleration phase, and a gradient built from it shows a visible crease at each edge, because the eye detects a change of slope in brightness even where the brightness itself is continuous.

const lerp = (a, b, t) => a + (b - a) * t;
const invLerp = (e0, e1, x) => (x - e0) / (e1 - e0);
const saturate = (s) => Math.min(1, Math.max(0, s));

## S.2 Smoothstep from four conditions

To remove the jump in slope, ask for a polynomial f(s)f(s) on [0,1][0, 1] whose value runs from 0 to 1 and whose slope is zero at both ends. That is four conditions:

f(0)=0,f(1)=1,f′(0)=0,f′(1)=0. f(0) = 0, \qquad f(1) = 1, \qquad f'(0) = 0, \qquad f'(1) = 0 . 

Four conditions fix the four coefficients of a cubic f(s)=as3+bs2+cs+df(s) = a s^3 + b s^2 + c s + d. The first two give d=0d = 0 and a+b+c=1a + b + c = 1; f′(0)=0f'(0) = 0 gives c=0c = 0; and f′(1)=0f'(1) = 0 gives 3a+2b=03a + 2b = 0. Solving, a=−2a = -2 and b=3b = 3:

smoothstep⁡(s)=3s2−2s3=s2(3−2s). \operatorname{smoothstep}(s) = 3s^2 - 2s^3 = s^2 (3 - 2s) . 

At s=0.25s = 0.25 this is 0.0625×2.5=0.156250.0625 \times 2.5 = 0.15625. Its slope f′(s)=6s(1−s)f'(s) = 6s(1 - s) peaks at s=1/2s = 1/2 with value 1.5, so the middle of a smoothstep moves 1.5 times faster than the clamp does. The total distance is the same; smoothstep borrows time from the ends and spends it in the middle.

value f(t)

0
1
0
0.5
1

first derivative f′(t)

0
1
0
1
1.5
2

second derivative f″(t)

0
1
-6
0
6

clamp(t)smoothstep 3t² − 2t³smootherstep 6t⁵ − 15t⁴ + 10t³
Figure S.1. The clamp (grey, dashed), smoothstep (black) and smootherstep (red) on [−0.25,1.25][-0.25, 1.25], with their first and second derivatives. Each derivative is drawn in three pieces because it can jump at 0 and 1. Smoothstep's second derivative jumps from 0 to 6 at t=0t = 0 and from −6-6 to 0 at t=1t = 1 (filled and open dots); smootherstep's does not jump.
GLSL defines the built-in in exactly these terms: smoothstep(edge0, edge1, x) computes t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0) and returns t * t * (3.0 - 2.0 * t).

Careful. The GLSL specification leaves the result undefined when edge0 >= edge1. Reversed edges, written to get a falling edge, work on most GPUs, but a portable shader writes 1.0 - smoothstep(e0, e1, x) instead.

Try it. Open the smoothstep sketch and drag edge0 and edge1 toward each other. When the gap is one pixel wide, the curve is the antialiased edge of Section S.4. Then set period to 4 s and watch the three dots: the grey one starts and stops abruptly, the black one eases, and the red one eases more gently still.

## S.3 Why noise uses the quintic

Smoothstep makes the slope continuous, but not the curvature. Its second derivative is f′′(s)=6−12sf''(s) = 6 - 12s: it is +6+6 just inside s=0s = 0 and −6-6 just inside s=1s = 1, and it is 0 outside. Where the shape of a curve is all that matters, that is invisible. Where the second derivative is used, it is not.

Perlin's original gradient noise used the cubic to blend between lattice cells. A surface displaced by that noise, or bump-mapped with it, is lit through its normals, and how fast the normal turns depends on the second derivative of the noise. At every lattice line that derivative jumps, and the lighting shows a crease along the grid. In 2002 Perlin replaced the cubic with a quintic whose first and second derivatives both vanish at the ends. Its six conditions, f(0)=0f(0) = 0, f(1)=1f(1) = 1, and f′f' and f′′f'' zero at both ends, give

smootherstep⁡(s)=6s5−15s4+10s3=s3(s(6s−15)+10). \operatorname{smootherstep}(s) = 6s^5 - 15s^4 + 10s^3 = s^3\bigl(s(6s - 15) + 10\bigr) . 

ttsmoothstepslope2nd deriv.smootherstepslope2nd deriv.
0006000
0.250.156251.12530.103521.05475.625
0.50.51.500.51.8750
0.750.843751.125−30.896481.0547−5.625
110−6100

The quintic pays for its smoothness with a steeper middle: its peak slope is 1.875 against smoothstep's 1.5. Chapter 4 builds value and gradient noise on this fade curve, and Chapter 3 uses both polynomials as easing functions.

Exercise. Find the degree-7 polynomial whose first three derivatives vanish at 0 and 1. Hint: the pattern of coefficients is −20,70,−84,35-20, 70, -84, 35, and the polynomial is symmetric in the sense f(1−s)=1−f(s)f(1 - s) = 1 - f(s).

## S.4 Smoothstep as an antialiasing edge

In a fragment shader, smoothstep most often converts a distance into coverage. Let dd be the signed distance from a pixel centre to a shape's edge, in pixels, negative inside. The coverage

α=1−smoothstep⁡(−0.5, 0.5, d) \alpha = 1 - \operatorname{smoothstep}(-0.5,\ 0.5,\ d) 

is 1 more than half a pixel inside, 0 more than half a pixel outside, and smooth across the one-pixel band between. For a pixel centre 0.2 px inside the edge, d=−0.2d = -0.2, s=0.3s = 0.3, and α=1−0.09×2.4=0.784\alpha = 1 - 0.09 \times 2.4 = 0.784. An exact box filter over a straight edge would give 0.7, so smoothstep draws a slightly sharper edge than true area coverage. Shaders that must stay one pixel wide at any zoom use fwidth(d) instead of 0.5 for the half-width; Chapter 5 derives both.

The heaviest users on the site are image filters and backgrounds: Paper's image filters bundle 72 calls, React Bits' backgrounds 57 and Metal FX 46.

## S.5 Toward a reusable API

The five functions below cover every use in this chapter. They belong in a shared core rather than in each domain, because the easing, noise, distance-field and filter chapters all need them.

lerp(a, b, t)            // a + (b − a)·t; t is not clamped
invLerp(e0, e1, x)       // (x − e0) / (e1 − e0); not clamped
saturate(s)              // clamp(s, 0, 1)
smoothstep(e0, e1, x)    // C¹ edge: s²(3 − 2s), s = saturate(invLerp(e0, e1, x))
smootherstep(e0, e1, x)  // C² edge: s³(s(6s − 15) + 10)

Three laws hold for both edges and make good unit tests: the value is 0 at e0 and 1 at e1; the value at the midpoint is exactly 0.5; and the curve is point-symmetric, f(1−s)=1−f(s)f(1 - s) = 1 - f(s).

## Demos in this chapter

demolibrarycalls to smoothstep in its bundlesection
Seven live image filtersPaper Shaders72S.4
One-component hero backgroundsReact Bits57S.4
Liquid chrome control surfaceMetal FX46S.4
Signature shader galleryPaper Shaders38S.4

## Key points

The clamped ramp is continuous, but its slope jumps at both edges, which shows as a jolt in motion and a crease in a gradient.
Smoothstep is the unique cubic with value 0 and 1 and zero slope at the ends: 3s2−2s33s^2 - 2s^3.
Smoothstep's second derivative jumps by 6 at each end, which creases the lighting of surfaces displaced by noise built on it.
Smootherstep, 6s5−15s4+10s36s^5 - 15s^4 + 10s^3, also zeroes the second derivative, at the cost of a steeper middle (slope 1.875).
In shaders, smoothstep across a one-pixel band turns a signed distance into antialiased coverage.
GLSL leaves smoothstep undefined for edge0 >= edge1; write 1.0 - smoothstep(e0, e1, x) for a falling edge.

## Further reading

Perlin, Improving Noise (2002): the paper that replaces the cubic fade with the quintic, and why.
Quilez, smoothstep functions: a catalogue of smooth step polynomials, rationals and their inverses.
Khronos, smoothstep reference page: the exact definition and the undefined case.
Wikipedia, Smoothstep: the general formula for the degree-(2n+1)(2n + 1) family.

      # Smoothstep and the fade curve

Two polynomials do most of the smoothing in the demos on webdev.teknium.io: 58 of the 76 demos whose bundles contain shader code call `smoothstep`, 490 times in all. This chapter derives smoothstep from four conditions, shows why noise and displaced surfaces need its fifth-degree relative, and reduces both to five functions a library can share. Afterwards you will be able to choose between the clamp, smoothstep and smootherstep by asking which derivative must be continuous, and to read a shader's `smoothstep(e0, e1, x)` as a statement about pixels.

## S.1 Ramps: lerp, inverse lerp and clamp

Three maps come first, because smoothstep is built from them. **Linear interpolation** goes from a parameter to a value, $\operatorname{lerp}(a, b, t) = a + (b - a)\,t$. **Inverse linear interpolation** goes back, from a value to the parameter that produces it:

$$ s = \frac{x - e_0}{e_1 - e_0} . $$

The **clamp** limits $s$ to $[0, 1]$. With edges $e_0 = 0.2$ and $e_1 = 0.8$, the input $x = 0.35$ gives $s = 0.15/0.6 = 0.25$, and any $x$ below 0.2 gives 0.

The clamped ramp is continuous, but its slope is not. Inside the edges the slope is $1/(e_1 - e_0) = 1.667$; outside it is 0. An object moved by this ramp starts at full speed with no acceleration phase, and a gradient built from it shows a visible crease at each edge, because the eye detects a change of slope in brightness even where the brightness itself is continuous.

```js
const lerp = (a, b, t) => a + (b - a) * t;
const invLerp = (e0, e1, x) => (x - e0) / (e1 - e0);
const saturate = (s) => Math.min(1, Math.max(0, s));
```

## S.2 Smoothstep from four conditions

To remove the jump in slope, ask for a polynomial $f(s)$ on $[0, 1]$ whose value runs from 0 to 1 and whose slope is zero at both ends. That is four conditions:

$$ f(0) = 0, \qquad f(1) = 1, \qquad f'(0) = 0, \qquad f'(1) = 0 . $$

Four conditions fix the four coefficients of a cubic $f(s) = a s^3 + b s^2 + c s + d$. The first two give $d = 0$ and $a + b + c = 1$; $f'(0) = 0$ gives $c = 0$; and $f'(1) = 0$ gives $3a + 2b = 0$. Solving, $a = -2$ and $b = 3$:

$$ \operatorname{smoothstep}(s) = 3s^2 - 2s^3 = s^2 (3 - 2s) . $$

At $s = 0.25$ this is $0.0625 \times 2.5 = 0.15625$. Its slope $f'(s) = 6s(1 - s)$ peaks at $s = 1/2$ with value 1.5, so the middle of a smoothstep moves 1.5 times faster than the clamp does. The total distance is the same; smoothstep borrows time from the ends and spends it in the middle.

```svg
<!-- the svg that src/figs/smoothstep.js prints is pasted here -->
```

**Figure S.1.** The clamp (grey, dashed), smoothstep (black) and smootherstep (red) on $[-0.25, 1.25]$, with their first and second derivatives. Each derivative is drawn in three pieces because it can jump at 0 and 1. Smoothstep's second derivative jumps from 0 to 6 at $t = 0$ and from $-6$ to 0 at $t = 1$ (filled and open dots); smootherstep's does not jump.

GLSL defines the built-in in exactly these terms: `smoothstep(edge0, edge1, x)` computes `t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0)` and returns `t * t * (3.0 - 2.0 * t)`.

> **Careful.** The GLSL specification leaves the result undefined when `edge0 >= edge1`. Reversed edges, written to get a falling edge, work on most GPUs, but a portable shader writes `1.0 - smoothstep(e0, e1, x)` instead.

> **Try it.** Open [the smoothstep sketch](lab:sketch?id=handbook/smoothstep) and drag `edge0` and `edge1` toward each other. When the gap is one pixel wide, the curve is the antialiased edge of Section S.4. Then set `period` to 4 s and watch the three dots: the grey one starts and stops abruptly, the black one eases, and the red one eases more gently still.

## S.3 Why noise uses the quintic

Smoothstep makes the slope continuous, but not the curvature. Its second derivative is $f''(s) = 6 - 12s$: it is $+6$ just inside $s = 0$ and $-6$ just inside $s = 1$, and it is 0 outside. Where the shape of a curve is all that matters, that is invisible. Where the second derivative is used, it is not.

Perlin's original gradient noise used the cubic to blend between lattice cells. A surface displaced by that noise, or bump-mapped with it, is lit through its normals, and how fast the normal turns depends on the second derivative of the noise. At every lattice line that derivative jumps, and the lighting shows a crease along the grid. In 2002 Perlin replaced the cubic with a quintic whose first and second derivatives both vanish at the ends. Its six conditions, $f(0) = 0$, $f(1) = 1$, and $f'$ and $f''$ zero at both ends, give

$$ \operatorname{smootherstep}(s) = 6s^5 - 15s^4 + 10s^3 = s^3\bigl(s(6s - 15) + 10\bigr) . $$

| $t$ | smoothstep | slope | 2nd deriv. | smootherstep | slope | 2nd deriv. |
|---:|---:|---:|---:|---:|---:|---:|
| 0 | 0 | 0 | 6 | 0 | 0 | 0 |
| 0.25 | 0.15625 | 1.125 | 3 | 0.10352 | 1.0547 | 5.625 |
| 0.5 | 0.5 | 1.5 | 0 | 0.5 | 1.875 | 0 |
| 0.75 | 0.84375 | 1.125 | −3 | 0.89648 | 1.0547 | −5.625 |
| 1 | 1 | 0 | −6 | 1 | 0 | 0 |

The quintic pays for its smoothness with a steeper middle: its peak slope is 1.875 against smoothstep's 1.5. [Chapter 4](lab:book?ch=4) builds value and gradient noise on this fade curve, and [Chapter 3](lab:book?ch=3) uses both polynomials as easing functions.

> **Exercise.** Find the degree-7 polynomial whose first three derivatives vanish at 0 and 1. Hint: the pattern of coefficients is $-20, 70, -84, 35$, and the polynomial is symmetric in the sense $f(1 - s) = 1 - f(s)$.

## S.4 Smoothstep as an antialiasing edge

In a fragment shader, smoothstep most often converts a distance into coverage. Let $d$ be the signed distance from a pixel centre to a shape's edge, in pixels, negative inside. The coverage

$$ \alpha = 1 - \operatorname{smoothstep}(-0.5,\ 0.5,\ d) $$

is 1 more than half a pixel inside, 0 more than half a pixel outside, and smooth across the one-pixel band between. For a pixel centre 0.2 px inside the edge, $d = -0.2$, $s = 0.3$, and $\alpha = 1 - 0.09 \times 2.4 = 0.784$. An exact box filter over a straight edge would give 0.7, so smoothstep draws a slightly sharper edge than true area coverage. Shaders that must stay one pixel wide at any zoom use `fwidth(d)` instead of 0.5 for the half-width; [Chapter 5](lab:book?ch=5) derives both.

The heaviest users on the site are image filters and backgrounds: [Paper's image filters](lab:demo?id=paper-image-filters) bundle 72 calls, [React Bits' backgrounds](lab:demo?id=reactbits-backgrounds) 57 and [Metal FX](lab:demo?id=metal-fx-chrome-controls) 46.

## S.5 Toward a reusable API

The five functions below cover every use in this chapter. They belong in a shared core rather than in each domain, because the easing, noise, distance-field and filter chapters all need them.

```js
lerp(a, b, t)            // a + (b − a)·t; t is not clamped
invLerp(e0, e1, x)       // (x − e0) / (e1 − e0); not clamped
saturate(s)              // clamp(s, 0, 1)
smoothstep(e0, e1, x)    // C¹ edge: s²(3 − 2s), s = saturate(invLerp(e0, e1, x))
smootherstep(e0, e1, x)  // C² edge: s³(s(6s − 15) + 10)
```

Three laws hold for both edges and make good unit tests: the value is 0 at `e0` and 1 at `e1`; the value at the midpoint is exactly 0.5; and the curve is point-symmetric, $f(1 - s) = 1 - f(s)$.

## Demos in this chapter

| demo | library | calls to `smoothstep` in its bundle | section |
|---|---|---:|---|
| [Seven live image filters](lab:demo?id=paper-image-filters) | Paper Shaders | 72 | S.4 |
| [One-component hero backgrounds](lab:demo?id=reactbits-backgrounds) | React Bits | 57 | S.4 |
| [Liquid chrome control surface](lab:demo?id=metal-fx-chrome-controls) | Metal FX | 46 | S.4 |
| [Signature shader gallery](lab:demo?id=paper-shaders-gallery) | Paper Shaders | 38 | S.4 |

## Key points

- The clamped ramp is continuous, but its slope jumps at both edges, which shows as a jolt in motion and a crease in a gradient.
- Smoothstep is the unique cubic with value 0 and 1 and zero slope at the ends: $3s^2 - 2s^3$.
- Smoothstep's second derivative jumps by 6 at each end, which creases the lighting of surfaces displaced by noise built on it.
- Smootherstep, $6s^5 - 15s^4 + 10s^3$, also zeroes the second derivative, at the cost of a steeper middle (slope 1.875).
- In shaders, smoothstep across a one-pixel band turns a signed distance into antialiased coverage.
- GLSL leaves `smoothstep` undefined for `edge0 >= edge1`; write `1.0 - smoothstep(e0, e1, x)` for a falling edge.

## Further reading

- [Perlin, Improving Noise (2002)](https://mrl.cs.nyu.edu/~perlin/paper445.pdf): the paper that replaces the cubic fade with the quintic, and why.
- [Quilez, smoothstep functions](https://iquilezles.org/articles/smoothsteps/): a catalogue of smooth step polynomials, rationals and their inverses.
- [Khronos, smoothstep reference page](https://registry.khronos.org/OpenGL-Refpages/gl4/html/smoothstep.xhtml): the exact definition and the undefined case.
- [Wikipedia, Smoothstep](https://en.wikipedia.org/wiki/Smoothstep): the general formula for the degree-$(2n + 1)$ family.

### Sketch gallery
Fifteen sketches from the book and this handbook, running live. Choose one, change its parameters, edit its source.

These are the sketches the writers wrote, unchanged, running in this page under the same contract as in the reader. They were chosen to cover the range: per-pixel frag sketches (dithering, distance fields), plots of mathematics (springs, smoothstep, FM sidebands), constructions (de Casteljau, Delaunay), stylised rendering (the ASCII donut, rough hachure, segment displays) and one algorithm stepped with the timeline (insertion sort). Edits are kept in this browser only; Revert restores the original.

Try it. In the dither lab, set the image to a gradient and compare Floyd–Steinberg with Atkinson: Atkinson diffuses only six eighths of the error, so its darkest and lightest tones clip to solid. In de Casteljau, slow the parameter and watch each level of the construction interpolate the level above it.

### Figures from the book
Six real figures, each computed by its writer's script, with its caption.

Each kind of figure the book uses appears once here: a physical construction, a composition of transforms, a geometric test, a quantizer with its error, a shading construction and a spectrum. Read the captions as much as the drawings: each one says what to look at.

air → glassair  n₁ = 1.00glass  n₂ = 1.50reflected, 4 %θ₁ = 30°θ₂ = 19.47°glass → airglass  n₁ = 1.50air  n₂ = 1.0030° → 48.59°θc = 41.81°55°: total internalreflection, k < 0sin θ₂ = (n₁ / n₂) sin θ₁ ; no real θ₂ exists when (n₁ / n₂) sin θ₁ > 1Figure 16.1. Left: a ray entering glass at 30° continues at 19.47°, and 4 % of the light reflects. Right: three rays leaving glass from one point. At 30° the ray exits at 48.59°. At the critical angle 41.81° it grazes the surface. At 55° it cannot leave, and refract() returns the zero vector.
xy1234123(2.707, 0.707)T(2, 0) · R(45°): rotate, then translatexy1234123(2.121, 2.121)R(45°) · T(2, 0): translate, then rotategrey: unit square · dotted: after the first step · red: result · dot: image of (1, 0)Figure 1.2. Order of composition, in mathematical axes (yy up). Left: T(2,0) R(45°)T(2,0)\,R(45°) rotates the square in place and then moves it. Right: R(45°) T(2,0)R(45°)\,T(2,0) moves it first, and the rotation then carries it around the origin. Products of matrices do not commute, and the right-most factor is applied to the point first.
even-odd: fill where crossings are oddnonzero: fill where winding ≠ 012+1+1centre: 2 crossings → even → outsidetip (black dot): 1 crossing → insidecentre: winding +1 +1 = 2 → insidetip: winding 1 → insideFigure 8.1. One pentagram, five points 144° apart on a circle of radius 100, filled by the two rules (y down). The probe at the centre casts a ray to the right that crosses two edges. Both edges run down the screen with the probe on their left, so each contributes +1+1. Even-odd counts 2 crossings and leaves the pentagon empty. Nonzero sums w=2w = 2 and fills it. A point in a tip (black dot) has one crossing and w=1w=1 under both rules. The shoelace sum of the path is ∫w dA=14,694.6\int w\,\mathrm dA = 14{,}694.6, which equals the tips (7,756.8) plus twice the inner pentagon (3,468.9). The even-odd fill covers 7,756.8 and the nonzero fill 11,225.7.

transfer: 4 levels01/32/3101/32/31input vQ(v)dashed: E[Q(v + n)] = vrounding error+1/6−1/6Q(v) − v4 levels, rounded4 levels + Bayer 4×41 bit, threshold 0.51 bit + white noise1 bit + Bayer 4×4v = 0v = 1
Figure 11.1. Left: the 4-level quantizer QQ (black), the identity that its dithered average follows (red, dashed) and its rounding error, a sawtooth of amplitude 1/61/6. Right: one ramp v=0→1v = 0 \to 1 in five renderings. Rounding to 4 levels bands; adding a Bayer 4×4 offset before rounding keeps 4 levels but removes the bands. At 1 bit a fixed threshold loses everything; white noise keeps the mean but clumps; a Bayer matrix keeps the mean with a regular pattern.
plane of incidenceNLVRH45°30°15°7.5°R = 2(N·L)N − LH = (L + V)/|L + V|angle(R, V) = 15°,  angle(N, H) = 7.5°flat floor, light 8° above the horizonhorizonPhong, n = 32 (dashed): 77 × 63 pxBlinn–Phong, n′ = 128 (red): 12 × 64 px50% contours in a 260 × 170 px view, 50° fovFigure 15.1. Left: the plane-of-incidence construction for LL at 45° and VV at 30°; HH (red) bisects LL and VV and sits 7.5° from NN, half the 15° between the mirror direction RR and VV. Right: 50% contours of Phong (nn = 32, dashed) and Blinn–Phong (n′n' = 128, red) on a flat floor seen through a 50° camera pitched 12° down, with the light 8° above the horizon straight ahead. The exponents give matched peaks in the plane, but the Blinn–Phong highlight is six times narrower across the view.
02004006008001000120014000−20−40−60−80−100−120−140frequency, Hz (fs = 8000, N = 1024, bin = 7.81 Hz)amplitude, dBC6 at −60 dBA3, C4, E4 at −6 dBrectangular: floor −49 dB at 938 HzHann: floor −127 dB at 938 HzFigure 23.2. One 1024-sample frame of a triad plus a C6 60 dB down, transformed with a rectangular window (grey) and a Hann window (red), each divided by its coherent gain. The rectangular skirt falls 6 dB per octave and buries the C6; the Hann skirt falls 18 dB per octave and reveals it at its true level.

### Figure lab
Edit an SVG figure and see it in both themes, checked against the vocabulary as you type.

The editor holds a figure in the book's SVG vocabulary; the right side renders it twice, pinned to light and to dark, through the same sanitiser the reader uses, and the list below runs the checker's figure rules. Load the broken sample to see each rule fire: a style element, hard-coded colours, an unknown class, an external image and missing viewBox.

  SVG Copy

  Light

Dark

### Markdown playground
The book's renderer and checker, live. Write a chapter section and see what readers will see.

The left pane is the dialect, the right pane is the reader's renderer, and the list underneath is the chapter checker: one title, numbered sections, KaTeX parses, no raw HTML, known lab: verbs and ids, figure rules and captions. Error lines are marked in the gutter. Your edits are kept in this browser per sample; Reset restores it. Math is checked once the KaTeX script has loaded.

  Markdown ResetCopy

  Rendered

### Prose clinic
Ten rewrites in the house voice, each with what changed.

Before · a hedged claim
It could be argued that error diffusion may potentially produce somewhat better results than ordered dithering in certain scenarios, although this might depend on various factors.

After
Error diffusion reproduces tone more accurately than ordered dithering, because it carries each pixel's rounding error to its neighbours instead of discarding it. Ordered dithering is still the right choice on a GPU, where every pixel must be computed independently.

State the claim, give the reason, and name the case where the other choice wins. Hedges add words and remove information.

Before · an analogy
Think of a spring animation like a rubber band: when you pull it and let go, it snaps back and wobbles a bit before settling down.

After
A spring animation integrates mx¨+cx˙+k(x−xtarget)=0m\ddot x + c\dot x + k(x - x_\text{target}) = 0 every frame. With damping ratio ζ=c/(2km)\zeta = c/(2\sqrt{km}) below 1 it overshoots by exp⁡(−πζ/1−ζ2)\exp(-\pi\zeta/\sqrt{1-\zeta^2}), 21.7 % for Motion's stiffness 320, damping 14 and mass 0.8, and then settles.

The analogy explains nothing a reader can compute with, and it breaks exactly where it matters: a rubber band has no damping ratio. The rewrite gives the equation, the one number that decides the behaviour, and a worked value from a real library's defaults.

Before · vague bullets
Important performance considerations
Key differences between approaches
Things to watch out for

After
A separable Gaussian blur costs 2n2n texture reads per pixel instead of n2n^2, so a 9-tap blur drops from 81 reads to 18.
Kawase blurs reach a similar width with 4 reads per pass by sampling between texels, at the cost of a less exact profile.
Blurring in sRGB instead of linear light darkens edges between bright and dark regions.

Each bullet in the first list names a topic; each bullet in the second states a fact the reader can act on. A bullet must be a complete sentence that could stand alone.

Before · an abstract claim
Bayer matrices distribute the threshold values evenly, which produces a pleasing, regular pattern for every grey level.

After
A 4 × 4 Bayer matrix holds each threshold 0,1,…,150, 1, \dots, 15 once. A flat grey of k/16k/16 therefore lights exactly kk of the 16 cells in every tile, so the average over a tile reproduces the grey exactly, and the matrix is ordered so that the lit cells for each kk are as spread out as possible.

"Evenly" and "pleasing" are judgements; the rewrite gives the property that makes them true, with numbers the reader can verify by counting.

Before · how without why
To animate a layout change with FLIP, record the element's first position, apply the change, record the last position, apply an inverse transform, and then animate the transform to zero.

After
Animating top, left, width and height forces the browser to recompute layout on every frame, which costs milliseconds per frame on a busy page. FLIP avoids that by letting layout happen once: it records the element's First box, applies the change, measures the Last box, Inverts the difference with a transform so the element appears not to have moved, and then Plays the transform back to zero, which the compositor animates without layout.

The steps are the same in both. The rewrite first says what problem the technique solves, so the reader knows when to reach for it and why each step exists.

Before · a claim about a library
Paper's dithering shader uses standard ordered dithering with a Bayer matrix.

After
Paper's dithering shader computes dithering = M / n² - 0.5 and lights a cell when shape + dithering reaches 0.5, that is when shape≥1−M/N2\text{shape} \ge 1 - M/N^2. The centred rule uses (M+0.5)/N2(M + 0.5)/N^2; dropping the half step biases average coverage by −1/(2N2)-1/(2N^2), which is −0.031-0.031 on a 4 × 4 matrix. At a grey of 0.3, Paper lights 4 of 16 cells where the centred rule lights 5.

The first sentence could be written without reading the code; the second could not. Claims about a library come from its source, and the most useful ones are where it differs from the textbook. The rewrite is condensed from Section 11.2 of the book.

Before · a caption that restates
Figure 4.4. A plot of fBm noise and its spectrum.

After
Figure 4.4. Left: four octaves of 1-D gradient noise with gain ½ and lacunarity 2, and their sum (red). Right: the power spectrum of six-octave sums, averaged over half-octave bands and three seeds. Above the lowest octave's band both are straight lines on log-log axes, with slopes close to −(2H+1)-(2H+1).

A caption is where the teaching happens: what is drawn, how it was obtained, and what to look at. "A plot of" tells the reader nothing the figure does not. The rewrite is the book's real caption.

Before · a vague Try it
Try it. Play around with the sketch to see how the parameters affect the result.

After
Try it. Open the spring explorer, set stiffness 320, damping 14 and mass 0.8, then lower hz from 60 to 15. The red curve, the same spring stepped once per frame, starts to oscillate and then diverges: at 15 Hz the time step is too long for this stiffness.

A Try it names the sketch, the exact change, and what the reader should see. Without the last part, a reader who sees something else cannot tell whether it is a bug.

Before · a generator described by its name
The ramp workload accumulates long-lived blocks among short-lived ones, as a program does when it builds up state over time.

After
The ramp generator never frees its first nine blocks, and every later free picks one of the six most recently allocated live blocks. Live memory climbs for about 20 operations to a plateau and stays there; blocks allocated together tend to die together.

The first sentence repeats what the generator's name promises. The second says what its code does, which a figure of its inputs confirmed and the name contradicted (Figure 10.6). Describe generated inputs by what they measurably produce.

Before · a cost claim without a measurement
Merge sort is much faster than insertion sort on large arrays.

After
Sorting 4,096 random numbers, insertion sort makes 4,221,857 comparisons and merge sort 43,989, 96 times fewer. Insertion sort's count grows with slope 2.00 on log–log axes and merge sort's with 1.17. On an array that is already sorted the order reverses: insertion sort makes n − 1 = 4,095 comparisons and merge sort 24,576.

"Much faster" is a judgement with no unit. The rewrite names the unit, gives the measured counts and the growth rates (Figure 10.2), and states the case where the claim reverses, which is the case a reader most needs to know.

### Briefs and messages
Templates for every message the coordinator sends.

The writer brief. Generated from the plan for each chapter; braces are filled from the chapter's entry.

You are writing Chapter {n}, "{title}" (slug {slug}), of the study book {Book}: the mathematics, algorithms and
techniques behind {subject}, written in the dialect and voice of {house book} so it can load into the same reader
with runnable sketches.

First read {path}/STYLE.md completely and follow it exactly. It gives the file locations (plan, inventory,
per-demo dossiers with the real shader and demo code), the research procedure, the voice, the markdown dialect,
the SVG figure vocabulary, the sketch contract, and the definition of done.

Your chapter: {n}. {title}: {about}

Scope (cover what the primary demos actually use in depth; treat the rest briefly):
{scope}

Primary demos (each must be discussed concretely, grounded in its dossier or source):
{one line per demo: id, library, demo title}

Secondary demos (mention where relevant): {ids}

Sketch ideas (adapt freely; 3–5 sketches):
{one line per idea}

Table of contents of the whole book, for cross-references with [Chapter N](lab:book?ch=N):
{every chapter: number, title, slug}

Write to chapters/{slug}.md, chapters/{slug}.json and sketches/{slug}/. Use work/{slug}/ for downloads and
figure-generator scripts. Write the chapter file early and keep it current. Do not touch other chapters' files.

Work until done means done: check.js exits 0 with --figs and you have looked at every figure PNG; every sketch
runs and you have looked at its output; every formula was verified numerically. Then reply with a short summary:
sections, figure count, sketches, anything uncertain.

The writer brief for a subject book. The same shape, with the chapter's place in the prerequisite graph (step 5) where the demo lists were.

You are writing Chapter {n}, "{title}" (slug {slug}), of {Book}, a textbook that teaches {subject} in order,
from first principles, with computed figures and runnable sketches.

First read {path}/STYLE.md completely and follow it exactly. It gives the voice, the markdown dialect, the figure
vocabulary, the sketch contract, the shared library, the cost model, the book conventions and the definition of done. Never
introduce a second value for anything the conventions table lists.

Your chapter: {n}. {title}: {about}

The reader already knows these terms (link to the chapter that defines each; do not re-derive them):
{one line per term: term, chapter}

This chapter defines, in this order:
{one line per term or method: name, original source (authors, year, link), one implementation to read}

Sections in full: {which methods, and their kind: algorithm, data structure, theorem, numerical method}

Cost model: {the unit the book counts, and what counts as one}

Playgrounds (adapt freely): {one line each: kind (explorer, stepper, race, scaling, worst-case builder) and what
it shows}. Every playground that animates also gets a static figure of its whole run.

Table of contents of the whole book, for cross-references with [Chapter N](lab:book?ch=N):
{every chapter: number, title, slug}

Lessons so far (from earlier chapters' reviews):
{one line per lesson}

Write to chapters/{slug}.md, sketches/{slug}/ and checks/{slug}.js. Write the chapter file early and keep it
current. Do not touch other chapters' files.

Work until done means done: check.js exits 0 with --figs and you have looked at every figure PNG; checks/{slug}.js
exits 0, asserts the numbers a reader reasons with and reads no toolchain file; every sketch runs and you have
looked at its output; the quick browser tier reports 0 problems. Then reply
with a short summary: sections, figures, sketches, anything uncertain.

The question when the kind of book is unclear. Sent before the inventory when the request does not settle which of the three kinds of book (step 1) to write. Fill in what the request names, and keep all three options even when one seems likely; with a multiple-choice question tool, send it as one question with three options.

Before I plan this, which kind of book do you want?

1. Explain a collection: one chapter per idea that {the items} share, every item explained concretely and
   linked, ending with an atlas of the items.
2. Teach the subject in order: from first principles, each chapter building only on earlier ones, with each
   method in full, playgrounds to step through, and an appendix comparing the methods side by side.
3. Survey the field: the approaches to {problem} organised into a taxonomy and compared on shared inputs,
   ending with comparison tables and measurements.

If you are not sure, 2 suits most requests for learning material.

The launch message. Short, because the brief is in a file.

You are one of 25 writers producing a study book on {subject}. Your complete brief is in {path}/prompts/{slug}.txt.
Read it first, then read STYLE.md in full, and carry out the brief to its definition of done. Reply at the end with
a short summary only.

The one budget message. What should have been sent at 19:15 instead of three messages in two minutes.

Budget change, effective now; this replaces any earlier instruction about length.
1. No new research: no web searches or fetches, no downloads, no reading of sources or dossiers you have not
   already read. Use what you have.
2. Keep everything you have made. Do not shorten, condense or drop sections, figures or sketches; finish any
   unfinished sketch rather than removing it. There is no length limit.
3. Finish: run check.js once, fix only reported errors, write the sidecar, and reply with a three-line summary.

The progress note to the person. One per finished chapter, sent as it lands.

Chapter {n} ({title}) is done ({k} of {total}). {f} figures, {s} sketches:
- {sketch}: {what it shows, in one line}
  …
From the libraries' code:
- {finding, with the library named and how it was found: read from source, ported and computed, or observed}
Not verified: {what the writer could not check}
Still running: {chapters}.

briefprompts/review.txt, the reviewer brief (planned, then called off)Copy
You are an independent technical reviewer for the study book *Uncommon Math* (the mathematics and algorithms behind the demos at https://webdev.teknium.io). Other writers produced the chapters; you did not write them, and your job is to find and fix what is wrong.

Read /home/claude/uncommon-math/STYLE.md first (it explains the files, dossiers, the markdown dialect, the figure vocabulary, the sketch contract and the tools).

Review these chapters: {CHAPTERS}  (files /home/claude/uncommon-math/chapters/<slug>.md, sketches in /home/claude/uncommon-math/sketches/<slug>/).

For each chapter:
1. Mathematics. Check every formula, derivation, constant and worked number. Recompute anything numeric with a short node script in /tmp/claude-0/-home-claude/3c3bfe60-ad78-575b-85a7-aeb488dbbaca/scratchpad/review/. Look especially for sign and convention errors, wrong constants (e.g. luminance weights, filter coefficients, magic numbers in hashes), wrong complexity claims, and derivations that skip a step the reader needs.
2. Claims about libraries and demos. Spot-check at least half of the claims about what a specific demo or library computes against its dossier (/tmp/claude-0/-home-claude/3c3bfe60-ad78-575b-85a7-aeb488dbbaca/scratchpad/dossiers/<demo-id>/: meta.json, shaders.glsl, entry.js). A claim the source does not support gets corrected or softened to what the source shows.
3. References. Open a sample of the Further reading URLs; remove any that do not exist or do not say what the entry claims.
4. Figures. Run `node /home/claude/uncommon-math/harness/check.js <chapter.md> --figs` and look at every figure PNG in /home/claude/uncommon-math/harness/_figs/. A figure must be correct (axes, values, construction) and legible; fix the SVG if not.
5. Sketches. Run each with `node /home/claude/uncommon-math/harness/run.js <sketch.js> --t 0,1,2 --sheet` and look at the output. Fix bugs; a sketch must show what its chapter says it shows.
6. Voice. Fix filler, analogies, hedged non-claims and fragment bullets where you see them, but do not rewrite sound prose or restructure chapters.

Edit the files in place with minimal, precise changes. Keep the dialect valid: check.js must still exit 0 after your edits. Do not touch chapters outside your list.

Reply with a short report per chapter: what you checked, each correction you made (one line each: section, what was wrong, what it is now), and anything you could not verify.

The technical review brief. The brief Scroll-Linked Motion used, beside or after the newcomer read (step 13). Its third paragraph, on what not to report, is what kept reviews to five to ten findings; the rest is specific to that subject and changes with the field.

briefprompts/technical.txt, the technical review briefCopy
You are the technical reviewer for {CHAPTER} of the study book *Scroll-Linked Motion: Designing and building pages that explain as you scroll*. You are an expert in browser rendering (threaded scrolling, the compositor, the rendering pipeline), CSS (sticky positioning, viewport units, scroll-driven animations), JavaScript animation, and motion and information design. You did not write the chapter, and you edit nothing.

All relative paths below are under /home/claude/book.

Read {CHAPTER FILE} completely, with its sidecar chapters/{SLUG}.json, its scene modules under scenes/{SLUG}/, its demos under demos/{SLUG}/, its figure generators under figs/{SLUG}/, and its number checks checks/{SLUG}.js. Look at the screenshots in shots/{N}/ and the figure PNGs in shots/figs/{SLUG}/.

Your purpose is a book that teaches correctly, not one that is exhaustive. Report what would mislead a learner, break code they copy, or contradict what browsers actually do. Do not report precision for its own sake: rounding, approximations the text presents as approximations, version-number disputes between sources, edge cases that do not change the lesson, or wording you would merely prefer. When a simplification is fine for teaching, leave it. Keep low-severity findings to at most five. A sound chapter usually yields five to ten findings in all; twenty means you are reporting precision for its own sake.

Check, and report the errors that matter:
1. Claims about browser behaviour, specifications and support that the lesson depends on, as of today (2026-11-29). Open the cited source with WebFetch where a claim matters; quote it briefly where it contradicts the text.
2. Numbers a reader would reason with: recompute the important ones (run node in the shell) from the chapter's own formulas, code or project.json.
3. Every code sample and demo: does it do what the text says? Run demos headless if useful (Playwright is at /opt/npm-tools/node_modules/playwright/index.mjs, Chrome at /usr/bin/google-chrome; see harness/shoot.mjs for the pattern). Look for bugs a reader would copy: non-passive listeners, layout thrashing, missing clamps, wrong units, missing reduced-motion handling.
4. Every figure and scene against the prose and against its own labels: wrong values, mislabelled parts, steps whose cards describe something the figure does not show.
5. Sources: each named result or method links its original source at first use, with authors and year where it is a paper or article; the links resolve.
6. Omissions an expert would flag: a well-known pitfall in the chapter's scope that a reader would hit and the chapter does not mention.

Format each finding as:
### <n>. <location: section and short exact quote>
- Kind: wrong | outdated | imprecise | unsupported | bug | omission
- Severity: high | medium | low
- Evidence: what you checked and what you found (with the source link or the command you ran).
- Fix: the corrected statement or code.

Write the report to review/{NN}-technical.md. Reply with one line: the number of findings by severity.

### Checklists
Tick through them; ticks stay in this browser.

#### Before any writer starts

The kind of book is settled; if the request did not make it clear, the person was asked (step 1).
The inventory's count matches an outside count: the source's own section counts, or a survey's list of methods.
Every item has a dossier with its source; for a demo, its bundle and, where it has any, its shaders.
The plan's assertion passes: every item is primary in exactly one chapter, or every term is defined before any chapter needs it.
The style guide has exemplars of a figure and a passage from a book the reader trusts.
Every chapter has a generated brief, an output folder and a scratch folder.
The checker, the sketch runner, KaTeX, a canvas library and an SVG rasterizer are installed and tested on a sample.
The chapters you care most about are in the first wave.
The research budget is decided before launch, not during the run.
The cost model is written down: the unit the book counts and what counts as one.
The shared library exists, and sketches, figure generators and check scripts all load it.
The book conventions table is written, and every brief says to read it first.

#### A chapter is done when

There is exactly one # Title, followed by a lead that states the problem and what the reader will be able to do.
Every ## section is numbered N.k, except Demos in this chapter, Key points and Further reading.
Every reference the chapter owns is discussed concretely, grounded in its source.
Every number, formula and trace in the text came from a script the writer ran, and every number in the prose teaches something the equation does not show.
Every sketch is linked from a Try it that says what to change and what to watch.
The chapter ends with Toward a reusable API, the demos table (in a collection book), key points and further reading.
Every key point is a complete sentence; every reference was actually opened.
check.js --figs exits 0, and the sidecar JSON lists demos, sketches and sources.
Every named method links its original source and one implementation at first use.
Each central method has its section in full: code or proof, invariants, cost in the book's unit, measured numbers.
Every playground that animates has a static figure of its whole run.
The chapter's check script asserts the numbers a reader reasons with, reads no toolchain file, and exits 0.

#### A figure is done when

A script evaluated the mathematics and printed the SVG; the script is kept in the work folder.
The root is <svg viewBox="0 0 680 H" font-size="11">, with no width or height.
Colour comes only from the vocabulary classes, currentColor and none.
Axes have ticks and units; every label names a value the drawing reaches.
No label overlaps a curve, another label or the edge, checked by looking at the PNG.
The caption says what is drawn, how it was obtained and what to look at.
A figure of many states merges runs and rows, draws each class as one path, and is under the size cap.
A walkthrough's frames come from the real implementation, and every frame has a caption.

#### A sketch is done when

meta has a title, chapter, a one-sentence about, a size and named parameters with ranges.
It imports only the book's own library and sketches, and uses no DOM and no network; randomness is seeded.
Its t = 0 frame is already informative, and what is on screen is labelled.
A frame takes under about 300 ms at the default size.
run.js --t 0,1,2 --sheet passes, and someone has looked at the sheet.
A sketch that plays a sequence declares step, reports { n, k } in env.tl, and opens paused at a linked step.
Random inputs come from a seed that is a parameter.
Shared code comes from the book's library or another sketch, not from a pasted copy.

#### The reader is done when

The book opens at 1440 and 390 px wide, in light and dark, with no console errors.
Canvases are sharp at 2× density: each backing store is the displayed size times the device pixel ratio.
Every link works in every chapter, the preface and appendices included, and every Try it opens its sketch with its parameters.
Timelines step, scrub and answer the arrow keys; walkthroughs step with Prev, Next, the dots and the arrow keys.
The source editor still highlights code after scrolling, and edits run.
Nothing is wider than the screen at 390 px.
Every form control follows the design system in both themes.
Someone has looked at the screenshots.
A resize, a rotation and a phone toolbar sliding keep the reader's place; Tab and Shift+Tab never land under a sticky layer.

#### During and after the run

Progress is watched through file times, not by reading transcripts.
Any change of plan goes out as one complete message.
The person gets a short note as each chapter lands, with findings and what is unverified.
The book is rebuilt and checked after the last chapter, and every sketch is rendered once more.
Book, work and transcript archives are packed, with downloaded packages listed rather than included.
Writers ran the quick browser tier once per finished pass; the coordinator ran the full tier once per chapter, on a quiet machine.
Every generator the book is built from is in the book archive.

Clear all ticks

