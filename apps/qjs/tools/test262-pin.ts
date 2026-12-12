// test262-pin.ts — which test262 tools/test262.ts fetches: a commit, and the SHA-256 of the files fetched (the lines
// `<path> <SHA-256 of its bytes>` of harness/, test/language/ and LICENSE, sorted by path: test262.ts, contentDigest).
// The same commit and digest as apps/js's (CTK-JS-019), so both fetch the same directory and their numbers compare;
// when CTK-JS-019 is on main this file and the fetch can go (CTK-JS-020 design-doc/01 §10.4). A file of its own,
// without imports, because the gate's configuration reads it (the fetch and its data pin).
export const TEST262_COMMIT = '380d42b73e4b386bdd4364655ca130b03c3ba735';
export const TEST262_SHA256 = '77e4030cff215fd3970b01cf838f756b5d3e55b0fe0352d28e52900c83489d7e';
/** the directory under the third-party directory it is extracted into */
export const TEST262_DIR = `test262-${TEST262_COMMIT.slice(0, 12)}`;
