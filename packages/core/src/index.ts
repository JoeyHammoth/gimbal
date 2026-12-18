/**
 * `@gimbal-llm/core` — the lawful core.
 *
 * Pure, deterministic, isomorphic: no I/O, no network, no process access. Every
 * export either computes an exact quantity, measures an empirical one, or refuses
 * with a coded error. The guarantee travels with the function.
 */
export { GimbalError, fail, isGimbalError, type GimbalErrorCode } from "./errors.js";
export { sha256Hex, shortHash } from "./sha256.js";

export {
  SIGNATURE_FORMAT,
  SIGNATURE_ALGORITHM,
  signaturePayload,
  parsePackSignature,
  packSignatureBinding,
  signaturePolicyReport,
  type PackSignature,
  type SignatureBinding,
  type SignaturePolicyReport,
} from "./signature.js";

export {
  SIGSTORE_BUNDLE_MEDIA_TYPE,
  SIGSTORE_KEY_DETAILS,
  base64Encode,
  base64Decode,
  sigstoreBundle,
  parseSigstoreBundle,
  verifySigstoreStatement,
  type SigstoreBundle,
  type SigstoreStatement,
} from "./sigstore.js";

export {
  comparePrograms,
  comparisonLabels,
  formatComparison,
  type AxisComparison,
  type ProgramComparison,
} from "./compare.js";

export {
  parseBenchConfig,
  planBench,
  benchProgram,
  benchCoverage,
  formatBenchPlan,
  formatBenchCoverage,
  type BenchConfig,
  type BenchModel,
  type BenchCondition,
  type BenchGrid,
  type BenchUnits,
  type BenchOrtho,
  type BenchCell,
  type BenchCounts,
  type BenchPlan,
  type BenchCellCoverage,
  type BenchCoverage,
} from "./bench.js";

export {
  vec,
  mat,
  cols,
  rows,
  zeros,
  identity,
  dot,
  norm,
  normFro,
  scale,
  add,
  sub,
  unit,
  cosine,
  matVec,
  transpose,
  matMul,
  gram,
  symmetricEigen,
  svd,
  singularValues,
  pinv,
  rank,
  conditionNumber,
  orthonormalRows,
  principalAnglesDeg,
  median,
  mean,
  stdev,
  type Vec,
  type Mat,
  type Eigen,
  type Svd,
  type EigenOptions,
  type PinvOptions,
} from "./linalg.js";

export {
  validatePack,
  sortedAxes,
  packHash,
  requireAxis,
  normalizePack,
  calibrate,
  gramReport,
  DEFAULT_MIN_ANGLE_DEG,
  type Axis,
  type AxisPack,
  type AxisReport,
  type GramReport,
} from "./axes.js";

export {
  orthogonalize,
  type OrthoMode,
  type OrthoOptions,
  type OrthoAxisReport,
  type OrthoResult,
} from "./orthogonalize.js";

export {
  canonicalize,
  programId,
  canonicalJson,
  termKey,
  term,
  layersText,
  parseLayers,
  normalizeLayers,
  scheduleKey,
  diffPrograms,
  addPrograms,
  negateProgram,
  emptyProgram,
  DELTA_DIVISOR,
  FULL_LAYERS,
  CONST_SCHEDULE,
  type Tick,
  type AxisId,
  type Metric,
  type LayerSet,
  type Schedule,
  type Term,
  type TermBase,
  type TermInput,
  type Op,
  type Program,
  type CanonicalProgram,
  type ProgramDiff,
} from "./program.js";

export {
  ALL,
  phase,
  role,
  andScope,
  orScope,
  notScope,
  canonicalScope,
  scopeMatches,
  scopeKey,
  scopeText,
  type Scope,
  type Phase,
  type Role,
  type Position,
} from "./scope.js";

export {
  parseGrammar,
  tokenize,
  parseScopeAtom,
  parseScopeTokens,
  parseSchedule,
  parseCoefficientToken,
} from "./grammar.js";

export { parseYaml, parseFlow, parseScalar, scalarText, type YamlValue, type YamlMap } from "./yaml.js";

export {
  parseSteerFile,
  steerFileFromValue,
  programFromSteerFile,
  steerFileWithProgram,
  serializeSteerFile,
  emptySteerFile,
  type SteerFile,
  type SteerBackend,
} from "./steerfile.js";

export { parsePackJson, packToJson, parseObservationsJson, PACK_FORMAT } from "./pack-json.js";
export {
  packToSafetensors,
  parsePackSafetensors,
  isSafetensorsContainer,
  SAFETENSORS_CONTAINER,
} from "./pack-safetensors.js";

export {
  budgetOf,
  enforceBudget,
  clampProjection,
  DEFAULT_MAX_BUDGET_FRAC,
  type BudgetOptions,
  type BudgetReport,
  type BudgetContribution,
} from "./budget.js";

export {
  applyProgram,
  projectOut,
  addScaled,
  type SteerOptions,
  type SteerResult,
  type AppliedTerm,
} from "./steer.js";

export {
  estimateResponse,
  responseFromMatrix,
  solveTargets,
  closedLoopStep,
  doseResponse,
  matrixScale,
  type Observation,
  type ResponseMatrix,
  type SolveResult,
  type DosePoint,
  type DoseResponse,
} from "./response.js";

export { renderPrompt, promptCoverage, type RenderedPrompt, type RenderOptions } from "./prompt.js";

export { metrics, metricByName, requireMetric, evaluateMetrics, type RunMetric, type MetricValue } from "./metrics.js";
export {
  axisPackFromSource,
  parseAxisSourceJson,
  validateProvenance,
  type AxisSource,
  type AxisProvenance,
  type AxisSourceKind,
  type AxisExtraction,
} from "./source.js";
export {
  sweepReport,
  formatSweep,
  type SweepPoint,
  type SweepReport,
} from "./sweep.js";
export {
  GSP_PROTOCOL,
  gspHealth,
  encodePack,
  decodePack,
  encodeGspRequest,
  decodeGspRequest,
  encodeGspResponse,
  decodeGspResponse,
  type GspHealth,
} from "./gsp.js";

export {
  interactionDefect,
  interactionMap,
  commutatorDefect,
  orderTest,
  type Readout,
  type InteractionReport,
  type OrderReport,
} from "./interaction.js";

export {
  createReferenceServer,
  runConformance,
  seededBugs,
  resetSeededBugState,
  type ConformanceRequest,
  type ConformanceResponse,
  type ConformanceServer,
  type ConformanceCheck,
  type ConformanceReport,
  type SeededBug,
} from "./conformance.js";

export {
  runVerifiers,
  programLawVerifier,
  type VerificationContext,
  type Verifier,
  type SyncVerifier,
  type VerifierChecker,
  type VerifierReport,
} from "./verifier.js";

export {
  REPAIR_PROMPT_FORMAT,
  EVIDENCE_ENTRY_FORMAT,
  EVIDENCE_LEDGER_FORMAT,
  overallVerdict,
  buildRepairPrompt,
  formatRepairPrompt,
  runRepairLoop,
  createEvidenceEntry,
  parseEvidenceLedger,
  appendEvidenceEntry,
  type RepairDiagnostic,
  type RepairPrompt,
  type RepairPromptInput,
  type RepairLoopOptions,
  type RepairLoopAttempt,
  type RepairLoopResult,
  type EvidenceChecker,
  type EvidenceEntry,
  type EvidenceEntryInput,
  type EvidenceLedger,
} from "./verification.js";

export {
  SPEC_LOCK_FORMAT,
  snapshotSpec,
  parseSpecSnapshot,
  compareSpec,
  parseSpecMutants,
  applySpecMutant,
  runSpecStrength,
  analyzeLawCoverage,
  type SpecFileHash,
  type SpecSnapshot,
  type SpecDiff,
  type SpecGuardReport,
  type SpecMutant,
  type SpecMutationCheck,
  type SpecChecker,
  type SpecMutantResult,
  type SpecStrengthReport,
  type LawCoverageLaw,
  type LawCoverageBehaviour,
  type LawCoverageGap,
  type LawCoverageReport,
} from "./spec.js";

export {
  diffRunRecords,
  formatRunDiff,
  planReplay,
  type RunDiff,
  type ReplayPlan,
} from "./replay.js";

export {
  parseRunRecordJson,
  runRecordToJson,
  formatRunRecord,
  verifyRunRecord,
  type RunVerification,
  type FieldCheck,
  type RunRecord,
  type RunBackend,
  type RunBackendKind,
  type RunTokens,
  type RunTimings,
  type RunBudget,
  type RunVerifier,
  type RunVerdict,
  type RunParam,
} from "./run.js";
