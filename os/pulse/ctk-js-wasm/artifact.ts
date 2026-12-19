import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Executable } from '../bytecode'
import type { Image } from './abi'

const abi = 'hosted/3'
const format = 'patchos.executable/1'
function digest(data: Uint8Array | string) {
  return bytesToHex(
    sha256(typeof data === 'string' ? new TextEncoder().encode(data) : data),
  )
}
export function compilerIdentity(jsx: string, hosted: string) {
  return digest(JSON.stringify([digest(jsx), digest(hosted), abi]))
}

export function identity(compilerId: string, wire: Executable, debug: boolean) {
  // Preserve slot order in arrays, normalize optional properties as in package JSON.
  const wireHash = digest(
    JSON.stringify(wire, (_, v) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, v[k]]),
          )
        : v,
    ),
  )
  const key = digest(JSON.stringify([format, compilerId, wireHash, debug, abi]))
  return { format, abi, compilerId, wireHash, key }
}
type Identity = ReturnType<typeof identity>
export function artifact(id: Identity, { bytes, host, ...metadata }: Image) {
  const descriptor = JSON.stringify(host)
  return {
    header: {
      ...id,
      bytesHash: digest(bytes),
      hostHash: digest(descriptor),
      byteLength: bytes.length,
      metadata,
    },
    bytes,
    descriptor,
  }
}
export type Artifact = ReturnType<typeof artifact>

export async function materialize(
  id: Identity,
  { header, bytes, descriptor }: Artifact,
) {
  if (
    !Object.entries(id).every(([k, v]) => header[k as keyof Identity] === v) ||
    !(bytes instanceof Uint8Array) ||
    header.byteLength !== bytes.length ||
    digest(bytes) !== header.bytesHash ||
    typeof descriptor !== 'string' ||
    digest(descriptor) !== header.hostHash
  )
    throw Error('Wasm image does not match the checked program')
  const start = performance.now()
  const code = await WebAssembly.compile(bytes as Uint8Array<ArrayBuffer>)
  const nativeMs = performance.now() - start
  const image: Image = {
    ...header.metadata,
    bytes,
    host: JSON.parse(descriptor),
  }
  const exports = WebAssembly.Module.exports(code).filter(
    (x) => x.kind === 'function',
  )
  if (
    image.host.attrs.length !== image.sites ||
    image.host.functions.length !== image.functions ||
    image.host.functions.some(
      (f) => !exports.some((x) => x.name === 'js:' + f.name),
    ) ||
    exports.filter((x) => x.name.startsWith('js:')).length !==
      image.functions ||
    exports.length !== image.functions + image.integers.length ||
    !image.integers.every((name) =>
      exports.some((x) => x.name === 'i32:' + name),
    ) ||
    WebAssembly.Module.imports(code).length !== image.imports
  )
    throw Error('Wasm image has unexpected imports or exports')
  return { code, image, nativeMs }
}
