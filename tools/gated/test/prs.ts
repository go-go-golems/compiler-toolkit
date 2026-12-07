// prs.ts — the pull requests of 2026-12-07 as planner cases: each a head commit against the main it started from.
// Their changed files are a fixture (fixtures/prs-2026-12-07.json, written by CTK-029's scripts/01-pr-changes.ts), so
// that the tests run in a gate's copy and in CI's shallow checkout; plan.test.ts compares the fixture with git where
// the commits are there.
//
// Files under ttmp/ are left out of the fixture and counted instead: naming a ticket folder here would make this file
// one of the folder's readers (select.ts), so that every later edit of those diaries would reach tools/gated. No code
// reads the ticket folders these pull requests changed (pullRequestChanges checks it), so they reach nothing.

import { ticketOf, ticketReaders } from '../../gate/select.ts';
import { changedBetween } from '../src/plan.ts';

export interface PrCase {
  name: string;
  what: string;
  base: string;
  head: string;
}

export const PR_CASES: PrCase[] = [
  { name: '#21', what: 'packages/workbench and apps/workbench (CTK-026), merged as 0f36cec', base: 'cd43b1dcf5bfa4b5fed6830c86ad4b479ff476c7', head: '7fea61881d1462f0114ea07cafe163c00088e9cf' },
  { name: '#22', what: 'the ladder, rungs 7, 9 and 10 (CTK-023, CTK-024), merged as cd43b1d', base: 'e822d4398ba6f23e91118477198f3639edf3b6f7', head: '3553905a296579ce7aef255644c7cf18cd1e57eb' },
  { name: '#24', what: 'runtime profiling, Doom on a worker (CTK-028), merged as 9ebe938', base: '0f36cec0ab4cf45cd57c3e671ca9c08c5c72543d', head: '644352f6049478014817ce1ce7ea070f957c4700' },
  { name: '#25', what: 'pass instrumentation (CTK-027), merged as ba6f512', base: '9ebe938955842cd9bc1736e0bce48b0f7e2b9eb5', head: '14af02f5f8a096eee24577c54357596efba692cd' },
  { name: '#26', what: 'the sema/lower split (CTK-025), merged as 6e334e7', base: 'ba6f512083bb215a313cdcf4937ab7bc4738342e', head: '9e10cda5300fc47e34858bbe0bee3ed46bd7166d' },
  { name: '#27', what: 'phase 4c combined (ctk-015-4c/combined at 89985a8)', base: '6e334e716a3f831484a301bcdfbbe77c6cf9e035', head: '89985a89d924d59123e49fe0434bec8464010028' },
  { name: '#27 inline-a64', what: "phase 4c's inlining and AArch64 agent (ctk-015-4c/inline-a64 at e4338c5)", base: 'ba6f512083bb215a313cdcf4937ab7bc4738342e', head: 'e4338c5ca32fb2cacdf084a6b214db7aead8e146' },
  { name: '#27 rv32-remat', what: "phase 4c's RV32 rematerialization agent (ctk-015-4c/rv32-remat at cd42e70)", base: 'cd43b1dcf5bfa4b5fed6830c86ad4b479ff476c7', head: 'cd42e70adbd20555ee2f41ab25bcffa8e86207d0' },
  { name: '#27 vectorize', what: "phase 4c's vectorizer agent (ctk-015-4c/vectorize at e6db2d4)", base: 'ba6f512083bb215a313cdcf4937ab7bc4738342e', head: 'e6db2d424419b49c24177776a12191949ab255f0' },
];

export interface PrChanges extends PrCase {
  /** the changed files outside ttmp/ */
  files: string[];
  /** how many files under ttmp/ changed */
  ticketFiles: number;
}

export function pullRequestChanges(repo: string, cases: PrCase[]): PrChanges[] {
  const readers = ticketReaders(repo);
  return cases.map(c => {
    const all = changedBetween(repo, c.base, c.head);
    const tickets = all.filter(f => f.startsWith('ttmp/'));
    const read = tickets.filter(f => (readers.get(ticketOf(f) ?? '') ?? []).some(r => !r.startsWith('tools/gated/test/fixtures/')));
    if (read.length) throw new Error(`${c.name}: ${read[0]} is in a ticket folder that code reads; the fixture would have to keep it`);
    return { ...c, files: all.filter(f => !f.startsWith('ttmp/')), ticketFiles: tickets.length };
  });
}
