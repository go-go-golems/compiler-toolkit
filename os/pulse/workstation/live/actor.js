// Slop executes each action in a transaction. A project is untrusted text.
const db = use('db')

function collection(ctx) {
  if (!ctx.visitor.id || ctx.visitor.guest)
    ctx.fail('permission_denied', 'Sign in to use saved projects')
  return 'people/' + ctx.visitor.id + '/projects'
}

function projectDoc(ctx, name) {
  // One Slop document segment. ASCII makes length equal to its UTF-8 size.
  if (
    typeof name !== 'string' ||
    !/^[A-Za-z0-9_.~:@+-]{1,200}$/.test(name) ||
    name === '.' ||
    name === '..'
  )
    ctx.fail('invalid_argument', 'Choose a single project name')
  return db.doc(collection(ctx) + '/' + name)
}

function validSource(p) {
  return (
    p &&
    typeof p.code === 'string' &&
    p.files &&
    typeof p.files === 'object' &&
    !Array.isArray(p.files) &&
    Object.entries(p.files).every(
      ([path, text]) =>
        typeof text === 'string' &&
        path.split('/').every((part) => part && part !== '.' && part !== '..'),
    )
  )
}

defineActor({
  actions: {
    listProjects: {
      requires: 'view',
      run(ctx) {
        return db
          .collection(collection(ctx))
          .get()
          .docs.map((doc) => {
            const { name, revision } = doc.data()
            return { name, revision }
          })
      },
    },
    loadProject: {
      requires: 'view',
      run(ctx, { name }) {
        const saved = projectDoc(ctx, name).get()
        if (!saved.exists) ctx.fail('not_found', 'No saved project')
        return saved.data()
      },
    },
    saveProject: {
      requires: 'interact',
      run(ctx, { name, project }) {
        const ref = projectDoc(ctx, name)
        if (!validSource(project))
          ctx.fail('invalid_argument', 'Expected project source')
        const previous = ref.get()
        const revision = previous.exists ? previous.data().revision + 1 : 1
        const { code, files } = project
        // Slop enforces its document byte limit on the complete record.
        ref.set({ name, revision, project: { code, files } })
        return { name, revision }
      },
    },
  },
})
