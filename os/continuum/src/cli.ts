import { writeSync } from 'node:fs';
import { Mailbox, accountProgram } from './index.ts';

const [path, cmd, name, amount] = process.argv.slice(2);
if (!path || !cmd) throw Error('Use cli.ts DATABASE start|post ID AMOUNT|step|crash|inspect');
const mailbox = new Mailbox(path);
try {
  switch (cmd) {
    case 'start': mailbox.start(await accountProgram(), 'sum'); break;
    case 'post': mailbox.enqueue(name, Number(amount)); break;
    case 'step': mailbox.advance(); break;
    case 'crash': mailbox.advance(() => { writeSync(1, 'uncommitted'); process.exit(1); }); break;
    case 'inspect': break;
    default: throw Error('Unknown mailbox command');
  }
  console.log(JSON.stringify(mailbox.inspect()));
} finally { mailbox.close(); }
