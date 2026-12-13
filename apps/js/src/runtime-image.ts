import { installBuiltins } from './builtins.ts';
import { decimalTables } from './decimal-tables.ts';
import { Image } from './image.ts';
import type { ImageProvider } from './image.ts';
import { mathTables } from './mathtables.ts';
import { IMAGE_OBJECTS, MATH_IMAGE_OBJECTS, NUMBER_IMAGE_OBJECTS } from './rtq/externs.ts';
import { WELL_KNOWN_SYMBOLS, wellKnownSymbolName } from './rtq/symbols.ts';

const numberTables = {
  ...decimalTables,
  // DecimalToFloat64 needs 800 digits and a flag.
  DecimalScratch: () => new Uint8Array(801),
  // WriteRaw needs an iovec and 244 bytes of text on the allocation-free abort path.
  AbortScratch: () => new Uint8Array(256),
};

// Only the recipe is shared. Image.object memoizes each address in the image
// being linked, including writable buffers such as MathRandomState.
function runtimeProviders(): ReadonlyMap<string, ImageProvider> {
  const providers = new Map<string, ImageProvider>();
  for (const name of IMAGE_OBJECTS) providers.set(name, image => {
    installBuiltins(image);
    return image.object(name);
  });
  for (const name of NUMBER_IMAGE_OBJECTS) providers.set(name, image => image.byteArray(numberTables[name]()));
  for (const name of MATH_IMAGE_OBJECTS) providers.set(name, image => image.byteArray(mathTables[name]()));
  for (const n of WELL_KNOWN_SYMBOLS) providers.set(wellKnownSymbolName(n), image => image.symbol(`Symbol.${n}`, 2));
  return providers;
}

const providers = runtimeProviders();
export const runtimeImage = (): Image => new Image(providers);
