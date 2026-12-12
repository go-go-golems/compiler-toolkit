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
export { functionKey, importFunction, importProgram, oneByteString, parseConstant, programListing, ImportError } from './program.ts';
export type { BytecodeFunction, Constant, LiteralValue, Program } from './program.ts';
export { heapNumberText, literalSites, parseSource, printG6, printsAs, recoverConstants, v8Literal } from './source.ts';
export type { LiteralSite, Source, SourceFunction } from './source.ts';
export { Ign, FEEDBACK_OPS, HOLE, InternalError, THROWING, arrayFrom, materialize, objectFrom } from './ir.ts';
export type { FeedbackRecorder, IgnIR } from './ir.ts';
export { DECLINE, HostRuntime, closureFunction, isInternal } from './runtime.ts';
export type { CompiledCode, HostContext, IgnRuntime } from './runtime.ts';
export { TRANSLATED, TRANSLATIONS, translate, translateFunction, UnsupportedError } from './translate.ts';
export type { Translation, Tx } from './translate.ts';
export { Tjs, ARG_REP, ARITH, Abort, CHECK_KINDS, Deopt, GENERIC_BINARY, GENERIC_IS, GENERIC_UNARY, Trap, checksOf, isNumberWorld } from './tjs.ts';
export type { CheckKind, FrameState, Rep, TjsContext, TjsIR } from './tjs.ts';
export { SPECULATIONS, integerFunctions, numberFunctions, speculate, speculateGeneric } from './speculate.ts';
export type { IntegerFunctions, NumberFunctions, OpSpeculation, Speculation, Sx } from './speculate.ts';
export { checkElimination, eliminateChecks } from './checks.ts';
export type { CheckStats } from './checks.ts';
export { HEAP_PAGES, defineTjs, entryName, int32Name, lowerIntegers, lowerProgram, lowerTjs } from './lower.ts';
export type { CompiledProgram, Lowered, LowerOptions, ProgramFunction } from './lower.ts';
export { KIND, defineEntry, fromBoundary, toBoundary } from './boundary.ts';
export { NO_NATIVE, NativeTrap, nativeInstance } from './native.ts';
export type { NativeInstance } from './native.ts';
export { CompiledTrap, compileProgram, engineFor } from './tier.ts';
export type { Engine, EngineName, Tier, TierStats } from './tier.ts';
export { CLASS_MAPS, FIELD, HEAP_NUMBER_MAP, HEAP_OBJECT_TAG, HeapView, I32_TAGGING, I64_TAGGING, LAYOUT, META_MAP, ODDBALL, ODDBALL_MAP, OddballKind, ROOT_ADDRESS, ROOT_MAPS, SIZE, VALUE_ODDBALLS, root, SMI_MAX, SMI_MIN, TAGGING, TAGGINGS, fieldsOf, fixedObjects, isSmiNumber } from './rtq/heap.ts';
export type { FixedField, OddballName, Tagged, Tagging } from './rtq/heap.ts';
export { ABORT, ABORT_REASONS, GLOBAL, PAGE, Rt, RuntimeModule, interpreterContext } from './rtq/lib.ts';
export type { ImageRefs, MemoryPlan } from './rtq/lib.ts';
export { BUILTIN_OBJECTS, ERROR_NAMES, builtinFunctionNames, builtinsByKey, installBuiltins } from './builtins.ts';
export type { BuiltinObject, BuiltinProperty, BuiltinValue } from './builtins.ts';
export { ATTR, DICT, Image, STATE, STRING_TABLE, registerImageObject } from './image.ts';
export type { Property } from './image.ts';
export { checkedRuntime, classLayout, classOfInstanceType, fieldOffset, instanceType, oneAtATime, runtimeClass, stringHashField } from './rtq/classes.ts';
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
export { bailoutCounts, callName, compileWhole, ignLiveness, speculateWhole } from './whole.ts';
export { PRUNED_STUB, pruneBuiltins } from './prune.ts';
export type { PruneResult } from './prune.ts';
export type { ForcedBailouts, GuardSite, IgnLiveness, WholeOptions, WholeProgram, WholeSpeculation } from './whole.ts';
export { HOT, profileNarrowing } from './narrow.ts';
export type { Narrowing } from './narrow.ts';
export { WHOLE_ENGINES, buildNative, buildWasm, runWhole } from './engines.ts';
export type { BuildInput, BuildTimes, WholeEngine, WholeRun } from './engines.ts';
export { STAGES_FORMAT, recordStages } from './stages.ts';
// our own front end (CTK-JS-019): source to the bytecode ign reads
export { FrontEndError, PARSE_OPTIONS, addressOf, compileSource, parseProgram } from './front/generate.ts';
export type { SourceProgram } from './front/generate.ts';
export { analyze } from './front/scopes.ts';
export type { Analysis, FunctionInfo, Scope, Variable } from './front/scopes.ts';
export { Assembler, Label as BytecodeLabel } from './front/assembler.ts';
export type { Stage, StageEvent, StageFunction, StageOp, StagesFile, StagesInput, Track } from './stages.ts';
// the number conversions' tables (runtime/conversions.rtq), registered as image objects
import './numtables.ts';
export { KINDS, MAX_POLYMORPHISM, PROFILE_FORMAT, ProfileError, ProfileRecorder, adversarialProfile, wrongMaps, mapPathText, withBailouts, describeMatch, describeProfile, describeSlot, feedbackOf, kindOf, matchProfile, mergeProfiles, readProfile, recordProfile, writeProfile } from './profile.ts';
export type { BailoutCount, FunctionProfile, Kind, MapPath, Profile, ProfileMatch, Receiver, SlotFeedback, SlotKind, Target } from './profile.ts';
