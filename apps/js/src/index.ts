// index.ts — the API of @go-go-golems/ctk-js, milestone 1: node's bytecode listing to a program (capture, listing,
// decode, program), the program to ign (ir, translate), ign interpreted with the host's values (runtime), and its
// integer functions translated to tjs (speculate, checks) and lowered to mid (lower). rtq/ is the runtime language's
// library layer (step 4): mid builders for tagged values and the heap, and NumberAdd written against them.

export { BYTECODES, V8_VERSION } from './bytecodes.ts';
export type { BytecodeRow, Implicit, OperandType } from './bytecodes.ts';
export { NODE_RELEASE, capture, captureNode, checkVersion, nodeDir, thirdParty, VersionError } from './capture.ts';
export type { Capture } from './capture.ts';
export { parseListing, ListingError } from './listing.ts';
export type { LanguageMode, Listing, RawConstant, RawFunction, RawHandler, RawInstr } from './listing.ts';
export { decodeAll, decodeAt, jumpTarget, printInstr, regName, regRef, DecodeError } from './decode.ts';
export type { Instr, RegRef } from './decode.ts';
export { importFunction, importProgram, oneByteString, parseConstant, programListing, ImportError } from './program.ts';
export type { BytecodeFunction, Constant, LiteralValue, Program } from './program.ts';
export { heapNumberText, literalSites, parseSource, printG6, printsAs, recoverConstants, v8Literal } from './source.ts';
export type { LiteralSite, Source, SourceFunction } from './source.ts';
export { Ign, HOLE, InternalError, THROWING, arrayFrom, materialize, objectFrom } from './ir.ts';
export type { IgnIR } from './ir.ts';
export { HostRuntime, isInternal } from './runtime.ts';
export type { HostContext, IgnRuntime } from './runtime.ts';
export { TRANSLATED, TRANSLATIONS, translate, translateFunction, UnsupportedError } from './translate.ts';
export type { Translation, Tx } from './translate.ts';
export { Tjs, ARG_REP, ARITH, CHECK_KINDS, Deopt, Trap, checksOf } from './tjs.ts';
export type { CheckKind, FrameState, Rep, TjsContext, TjsIR } from './tjs.ts';
export { SPECULATIONS, integerFunctions, speculate } from './speculate.ts';
export type { IntegerFunctions, OpSpeculation, Speculation, Sx } from './speculate.ts';
export { checkElimination, eliminateChecks } from './checks.ts';
export type { CheckStats } from './checks.ts';
export { lowerIntegers, lowerTjs } from './lower.ts';
export type { Lowered, LowerOptions } from './lower.ts';
export { nativeModule } from './native.ts';
export type { NativeModule } from './native.ts';
export { compileIntegers } from './tier.ts';
export { FIELD, HEAP_NUMBER_MAP, HEAP_OBJECT_TAG, HeapView, I32_TAGGING, I64_TAGGING, InstanceType, LAYOUT, META_MAP, ODDBALL, ODDBALL_MAP, OddballKind, SIZE, SMI_MAX, SMI_MIN, TAGGING, TAGGINGS, fieldsOf, fixedObjects, isSmiNumber } from './rtq/heap.ts';
export type { FixedField, OddballName, Tagged, Tagging } from './rtq/heap.ts';
export { GLOBAL, Rt, RuntimeModule, interpreterContext } from './rtq/lib.ts';
export type { Label } from './rtq/lib.ts';
export { defineInitHeap, defineNumberAdd, defineNumberArithmetic, defineNumberComparisons, defineNumberConversions } from './rtq/number.ts';
export { RtqError } from './rtq/ast.ts';
export type { SourceFile } from './rtq/ast.ts';
export { parse } from './rtq/syntax.ts';
export { check } from './rtq/check.ts';
export type { Callable, Checked } from './rtq/check.ts';
export { compileRtq, lower } from './rtq/lower.ts';
export { EXTERN_MACROS } from './rtq/externs.ts';
export type { ExternMacro } from './rtq/externs.ts';
export { layout } from './rtq/types.ts';
export { RUNTIME_DIR, runtimeSources } from './rtq/sources.ts';
export { CONSTANT_OPERAND, booleanBranchProblems, constantIndices, jumpDestination, registerOperands, switchTable, verifyFunction } from './verify.ts';
