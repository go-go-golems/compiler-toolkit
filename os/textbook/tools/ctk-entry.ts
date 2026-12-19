import { decode, validate, translate } from '@go-go-golems/ctk-wasm';
import { WASM3, mid, verifyMid, profileMid, readProfile, profileText } from '@go-go-golems/ctk-mid';
import { tk } from '@go-go-golems/compiler-toolkit';
import { instantiate } from '@go-go-golems/ctk-run';
export function lift(bytes: Uint8Array) {
  const m = decode(bytes, { features: WASM3 });
  validate(m, WASM3);
  const ir = translate(m, WASM3, {});
  return { module: m, ir, features: WASM3 };
}
export { mid, tk, WASM3, verifyMid, profileMid, readProfile, profileText, instantiate };
