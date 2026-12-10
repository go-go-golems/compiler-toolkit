// gc-wasm-1.test.ts — share 1 of the whole programs under the collector's stress mode on WebAssembly (gc-helpers.ts)
import { gcTests } from './gc-helpers.ts';

gcTests('wasm', 1);
