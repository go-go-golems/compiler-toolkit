import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ALL, NODE, at } from '#gate/lib.ts';

const ticket = 'ttmp/2026/12/13/CTK-JVM-002--implement-a-java-21-class-file-frontend-and-scalar-jvm-backend';
export default (g: GateConfig) => {
  const jtreg = 'ctk-jtreg-f563cf09856563245a02ed11a56265597d214b24';
  g.dataPins(root => ({ [jtreg]: createHash('sha256').update(readFileSync(root + '/' + ticket + '/scripts/jtreg.json')).digest('hex') }));
  g.fetch({ name: jtreg, what: 'Pinned OpenJDK jtreg C2 integer cases', argv: ['node', ticket + '/scripts/02-fetch.mjs'] });
  const compare = [...NODE, ticket + '/scripts/03-jtreg.mjs', '"{thirdParty}"'].join(' ');
  g.suite({
    name: 'jvm/jtreg', what: 'Adapted OpenJDK jtreg integer cases, compared to javac on OpenJDK 21',
    cwd: '.', argv: ['bash', '-ec', compare + ' && TK_CHECKS=1 ' + compare],
    arch: ['x64'], report: 'exit', jobs: 1, minutes: 1, timeout: 10, workspaces: ['apps/jvm'],
    inputs: { paths: [ticket + '/scripts/**'], tools: ['node'], npm: true }, fetch: [jtreg],
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['jvm/jtreg'], when: 'reached', strength: 'required', why: 'OpenJDK scalar cases' });
  const run = [...NODE, ticket + '/scripts/01-openjdk.mjs'].join(' ');
  g.suite({
    name: 'jvm/openjdk', what: 'Java 21 class files through Mid, plus independent Mid to JVM',
    cwd: '.', argv: ['bash', '-ec', run + ' && TK_CHECKS=1 ' + run],
    arch: ['x64'], report: 'exit', jobs: 1, minutes: 1, timeout: 10, workspaces: ['apps/jvm'],
    inputs: { paths: [ticket + '/scripts/**'], tools: ['node'], npm: true },
    expect: { ok: at(1) }, tiers: ALL,
  });
  g.join('test', { suites: ['jvm/openjdk'], when: 'reached', strength: 'required', why: 'Ticket-local JVM import and emission' });
};
