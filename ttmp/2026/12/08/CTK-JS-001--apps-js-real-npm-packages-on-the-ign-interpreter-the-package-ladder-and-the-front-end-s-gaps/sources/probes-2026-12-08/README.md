# The package probes of 2026-12-08 (CTK-038's conversation)

Each driver requires a package from a local node_modules (the learn-grids site's, read-only: ms 2.1.3,
fast-deep-equal 3.1.3, cookie 1.1.1, semver 6.3.1, picomatch 4.0.4, acorn 8.17.0, react and react-dom 19.2.7,
scheduler 0.27.0) and prints deterministic results. Each was bundled with the workspace's esbuild 0.28.2:

    esbuild X.js --bundle --platform=node --format=iife --outfile=X.bundle.js

and run on the ign interpreter under node 22.23.5:

    node --stack-size=4000 --conditions=ctk-source apps/js/src/cli.ts run X.bundle.js --check

`X.result.txt` is what that printed (stack lines removed). All seven failed before printing anything; the causes are
literal boilerplates, handler tables and non-integral number constants. `lit.js` shows how node's listing prints a
literal's boilerplate (`<ObjectBoilerplateDescription[8]>`), an array boilerplate (`<FixedArray[3]>`) and a double
(`<HeapNumber 3.14159>`), and that CreateObjectLiteral and the outer CreateArrayLiteral carry source positions.
