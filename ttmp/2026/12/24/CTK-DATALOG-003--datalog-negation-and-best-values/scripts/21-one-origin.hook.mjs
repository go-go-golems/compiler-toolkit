// Takes the origin of the better value out of mid.ts while it is loaded: a value improved in place keeps the first one.
import { registerHooks } from 'node:module';
const line = "if (t.origins) c.store(c.word(t.origins, old), args[t.arity]);";
registerHooks({ load(url, context, next) {
  const r = next(url, context);
  if (!url.endsWith('/apps/datalog/src/mid.ts')) return r;
  if (!String(r.source).includes(line)) throw Error('the line is not there');
  return { ...r, source: String(r.source).replace(line, '') };
} });
