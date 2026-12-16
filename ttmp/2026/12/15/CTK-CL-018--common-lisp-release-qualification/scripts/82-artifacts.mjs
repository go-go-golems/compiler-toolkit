import { cpSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { roots, consume } from './81-roots.mjs';

const work = process.argv[2], [a,b] = roots(work);
for (const checks of [false,true]) {
  if (checks) a.env.TK_CHECKS = b.env.TK_CHECKS = '1';
  for (const [from,to,writer,reader] of [[a,b,'vm','native'],[b,a,'native','vm']]) {
    const data = join(work,'state-'+writer+'-'+checks);
    mkdirSync(data);
    cpSync(new URL('82-state.lisp',import.meta.url),join(data,'state.lisp'));
    console.log('checks',checks,'writer',writer,'reader',reader);
    consume(from,'82-consumer.mjs','write',writer,data);
    consume(to,'82-consumer.mjs','read',reader,data);
    consume(from,'82-consumer.mjs','rollback',writer,data);
  }
}
