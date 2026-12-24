// Counts the text keys while relation.ts is loaded: node --conditions=ctk-source --import <this file> 19-count-keys.ts ROOT
import { registerHooks } from 'node:module';
globalThis.keys = 0;
registerHooks({ load(url, context, next) {
  const r = next(url, context);
  if (!url.endsWith('/apps/datalog/src/relation.ts')) return r;
  const source = String(r.source).replace(/function (?:prefixKey|tupleKey(?![^]*prefixKey))\([^)]*\)[^{]*\{/, m => m + ' (globalThis /* any */).keys++;');
  if (source === String(r.source)) throw Error('tupleKey not found');
  return { ...r, source };
} });
