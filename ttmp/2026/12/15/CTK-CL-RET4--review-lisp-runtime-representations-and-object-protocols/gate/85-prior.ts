// Compose the CL-015 historical campaign. Each ticket owns its joins,
// inputs and expected results. Link this file once with any new suites.
import type { GateConfig } from '@go-go-golems/ctk-gate';
import inventory from '../../../13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate/74-inventory.ts';
import vmOracle from '../../../14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/gate/79-vm-oracle.ts';
import conditions from '../../CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/86-conditions.ts';
import ansiRecovery from '../../CTK-CL-013--common-lisp-conditions-restarts-and-debugger/gate/87-ansi-recovery.ts';
import expansion from '../../CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/gate/83-expansion.ts';
import pattern from '../../CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/gate/84-pattern.ts';
import places from '../../CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/gate/85-places.ts';
import owners from '../../CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/88-owners.ts';
import stages from '../../CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/89-stages.ts';
import numericBoundary from '../../CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/76-numeric-boundary.ts';
import numbers from '../../CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/80-numbers.ts';
import real from '../../CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/81-real.ts';
import complex from '../../CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/82-complex.ts';
import arrayContract from '../../CTK-CL-014A--common-lisp-arrays-and-sequences/gate/68-array-contract.ts';
import arrayIntegration from '../../CTK-CL-014A--common-lisp-arrays-and-sequences/gate/69-array-integration.ts';
import arrayStorage from '../../CTK-CL-014A--common-lisp-arrays-and-sequences/gate/70-array-storage.ts';
import sequences from '../../CTK-CL-014A--common-lisp-arrays-and-sequences/gate/71-sequences.ts';
import ansiSequences from '../../CTK-CL-014A--common-lisp-arrays-and-sequences/gate/72-ansi-sequences.ts';
import ansiIdentity from '../../CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/62-ansi-identity.ts';
import identity from '../../CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/63-identity.ts';
import packages from '../../CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/64-packages.ts';
import hash from '../../CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/65-hash.ts';
import types from '../../CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/66-types.ts';
import identityIntegration from '../../CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/67-integration.ts';
import ansiIo from '../../CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/55-ansi-io.ts';
import streams from '../../CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/56-streams.ts';
import format from '../../CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/57-format.ts';
import files from '../../CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/58-files.ts';
import reader from '../../CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/59-reader.ts';
import streamReference from '../../CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/60-stream-reference.ts';
import library from '../../CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/51-library.ts';
import loop from '../../CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/52-loop.ts';
import libraryStructures from '../../CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/53-structures.ts';
import listLibrary from '../../CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/54-list-library.ts';
import libraryAnsi from '../../CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/61-library-ansi.ts';
import classProtocols from '../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/40-class.ts';
import classes from '../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/41-classes.ts';
import longCombination from '../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/42-long.ts';
import methods from '../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/42-methods.ts';
import objects from '../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/43-objects.ts';
import structureUniverse from '../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/44-structures.ts';
import clients from '../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/45-clients.ts';
import documentation from '../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/46-documentation.ts';
import pairedPrograms from '../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/gate/47-paired.ts';

export default (g: GateConfig) => {
  for (const configure of [
    inventory, vmOracle, conditions, ansiRecovery, expansion, pattern,
    places, owners, stages, numericBoundary, numbers, real,
    complex, arrayContract, arrayIntegration, arrayStorage, sequences, ansiSequences,
    ansiIdentity, identity, packages, hash, types, identityIntegration,
    ansiIo, streams, format, files, reader, streamReference,
    library, loop, libraryStructures, listLibrary, libraryAnsi, classProtocols,
    classes, longCombination, methods, objects, structureUniverse, clients,
    documentation, pairedPrograms,
  ]) configure(g);
};
