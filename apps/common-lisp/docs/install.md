# Install the private Common Lisp workspace

This is a source installation for trusted local programs. It includes the Common Lisp compiler, the embedded Lisp library, the toolkit, Mid, the execution library and its backend dependencies. Node reads the TypeScript sources directly. Use the `ctk-source` export condition when launching a script. The REPL command supplies it for you.

## Requirements

- Linux on x86-64 or AArch64, Node 22.18 or later and npm with version 3 lockfile support.
- A local C compiler and linker, Node development headers including `node_api.h`, and a writable temporary directory for the native backend and generated C bindings. The bytecode REPL does not require this toolchain.
- An existing parent directory for a new release. Keep writable application data and compiler caches outside the installed sources.

This package is private. Prepare the distribution from a trusted checkout or use the complete staged directory supplied by its maintainer. If you received that directory, start at **Install in the new directory**.

## Prepare a release from a checkout

From the repository root, choose an unused destination with an absolute path.

```sh
node apps/common-lisp/scripts/stage.ts /tmp/ctk-lisp-release
```

The equivalent workspace command is `npm run -s stage -w apps/common-lisp -- /tmp/ctk-lisp-release`. The command reads the production dependency links in `package-lock.json`, checks the embedded Lisp library against `apps/common-lisp/lib` and writes the private workspace and its production lockfile. Development dependencies are excluded. A stale embedded library requires regenerating the checked file with `npm run embed-library -w apps/common-lisp` and reviewing its diff before preparing a new release.

The last output line identifies the SHA-256 of `SHA256SUMS`. Record that digest with the reviewed source revision. Ship the entire directory before installing it. To verify an independently obtained release, compare the digest against the trusted value supplied by the producer. The file list alone cannot authenticate a release.

## Install in the new directory

```sh
cd /tmp/ctk-lisp-release
sha256sum SHA256SUMS
sha256sum --quiet -c SHA256SUMS
npm ci --offline --ignore-scripts --no-audit --no-fund
npm ls --omit=dev --all
npm run -s repl -w apps/common-lisp < apps/common-lisp/examples/counter.lisp
```

The final two lines should be `16` and `5`. For an interactive session, run `npm run -s repl -w apps/common-lisp` without redirecting input. Finish the input stream to leave the REPL.

npm creates links from `node_modules/@go-go-golems` to the local workspaces. Keep those links and the source directories together. Copying the TypeScript modules directly under `node_modules` can fail with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`. If a dependency is missing, return to the complete source release and install it in a clean directory. The offline lock is self-contained.

## Use the installed compiler

Create `example.mjs` in the release root, where the workspace links are visible to Node. Imports resolve from the module file's location.

```js
import { Session, printer } from '@go-go-golems/ctk-common-lisp'

const session = new Session()
try {
  const output = printer(session.world)
  const words = session.evaluate('(values 17 nil)')
  console.log(words.map(word => output.print(word)))
} finally {
  session.close()
}
```

Run `node --conditions=ctk-source example.mjs`. Expect two printed values, `17` and `NIL`.

For native compilation import `native` from the Lisp package and `nativeWindow` from `@go-go-golems/ctk-run/window`. Call `session.use(native(nativeWindow))` before compiling the function. Compare `session.describe().native.invocations` before and after its execution to check that native code ran. The linker builds code for the local process. Repeat the build on the destination machine.

## Application data and upgrades

The `systems` entry point accepts a filesystem rooted at private application data. A system using ASDF needs a separately prepared trusted ASDF 3.3.7.3 tree in `/cl-asdf/` under that provider. The bootstrap checks the source digest. Read-time evaluation, system definitions and native bindings can execute code. Grant them only to programs you trust. A host using the SQLite example likewise supplies its reviewed SQLite 3.54.1 sources.

Keep the previous release, application source, cache configuration and a known-good saved state together. Install a candidate in another directory. Use a new cache revision for a compiler, macro-expansion policy or build configuration change. To check restored behavior, reattach the destination's file and foreign services during `restore`, then invoke the saved entry. A resumed ASDF installation uses `resume()`.

An incompatible compiled file or image requires a rebuild from trusted source. Keep the earlier bytes intact. Never substitute a new version marker to force the reader to accept old data. For rollback, run the previous installation against its matching state and data. If an application changes a persistent data format, its own migration and rollback procedure is also necessary.
