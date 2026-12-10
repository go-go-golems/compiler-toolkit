// gc-wasm-9.test.ts — share 9 of the whole programs under the collector's stress mode on WebAssembly (gc-helpers.ts)
import { gcTests } from './gc-helpers.ts';

gcTests('wasm', 9);
