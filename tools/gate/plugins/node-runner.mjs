// Run one explicit file using Node's structured test stream. In particular,
// test-name-pattern matching zero tests must not count the synthetic file
// wrapper as a successful test. This runner deliberately rejects skipped-only
// selections, and writes a record only after the stream ends.
import { run } from 'node:test';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
const {values} = parseArgs({options:{records:{type:'string'},file:{type:'string'},names:{type:'string'}}});
if(!values.records||!values.file)throw Error('--records and --file required');
const pattern=values.names===undefined?undefined:values.names.startsWith('/')&&values.names.lastIndexOf('/')>0
  ?new RegExp(values.names.slice(1,values.names.lastIndexOf('/')),values.names.slice(values.names.lastIndexOf('/')+1))
  :new RegExp(values.names);
const target=resolve(values.file);
const tests=[];
let summary;
for await(const event of run({files:[target],...(pattern?{testNamePatterns:[pattern]}:{})})) {
  const d=event.data;
  if(event.type==='test:summary'&&!d.file)summary=d;
  if(event.type!=='test:pass'&&event.type!=='test:fail')continue;
  // File wrappers are reported using the file path as their name.
  if(d.details?.type==='suite'||d.name===target||d.name===values.file||d.name===d.file)continue;
  tests.push({name:d.name,file:d.file,line:d.line,status:d.skip||d.todo?'skip':event.type==='test:pass'?'pass':'fail'});
}
const count=status=>tests.filter(t=>t.status===status).length;
const passed=count('pass'),failed=count('fail'),skipped=count('skip');
const mode=process.env.TK_CHECKS;
const key=mode&&mode!=='0'&&mode!=='false'?'checks-on':'checks-off';
writeFileSync(values.records,JSON.stringify({schema:'ctk-records/1',runner:'node:test',records:[{key,passed,failed,skipped,detail:{tests}}]})+'\n');
if(!summary||!summary.success||!passed||failed)process.exitCode=1;
console.log(JSON.stringify({file:values.file,passed,failed,skipped}));
