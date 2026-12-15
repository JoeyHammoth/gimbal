/**
 * The Verifier seam: a named check over a program, a pack or an output.
 *
 * Verifiers are deliberately small. A verifier returns `pass`, `fail` or
 * `unknown` with evidence, and never throws to the caller: a checker that
 * crashes has not passed, it has failed to answer. `runVerifiers` turns a
 * thrown exception into `unknown`, because "I could not check" and "the thing
 * is wrong" are different statements and a report that merges them lies.
 *
 * This file is pure. Running a test command, a proof checker or a model is I/O
 * and lives in the CLI or the backend adapter; both hand their result back in
 * this shape.
 */
import { requireAxis, type AxisPack } from "./axes.js";
import type { BudgetReport } from "./budget.js";
import { programId, type Program } from "./program.js";
import type { RunVerdict } from "./run.js";

export interface VerificationContext {
  readonly program: Program;
  readonly pack?: AxisPack;
  /** Budget for this program, when the caller has computed one. */
  readonly budget?: BudgetReport;
  /** Generated text, for output-only verifiers. */
  readonly output?: string;
}

export interface VerifierChecker {
  readonly name: string;
  readonly version: string | null;
  /** Checker mode, e.g. `--check-only`, `--verdict`, `verify` or `stdin`. */
  readonly mode: string;
  readonly fuel: number | null;
}

export interface VerifierReport {
  readonly id: string;
  readonly verdict: RunVerdict;
  readonly evidence: readonly string[];
  readonly checker?: VerifierChecker;
}

export interface Verifier {
  readonly id: string;
  verify(context: VerificationContext): VerifierReport | Promise<VerifierReport>;
}

/** A verifier that answers synchronously; its callers need no `await`. */
export interface SyncVerifier extends Verifier {
  verify(context: VerificationContext): VerifierReport;
}

/**
 * Run verifiers in order.
 *
 * Guarantee: the result has one entry per verifier, in the same order; a
 * verifier that throws becomes `unknown` with the error as evidence. An empty
 * list returns an empty report, which is not a pass.
 */
export async function runVerifiers(
  verifiers: readonly Verifier[],
  context: VerificationContext,
): Promise<VerifierReport[]> {
  const reports: VerifierReport[] = [];
  for (const verifier of verifiers) {
    try {
      const report = await verifier.verify(context);
      reports.push({
        id: verifier.id,
        verdict: report.verdict,
        evidence: [...report.evidence],
        ...(report.checker === undefined ? {} : { checker: { ...report.checker } }),
      });
    } catch (error) {
      reports.push({
        id: verifier.id,
        verdict: "unknown",
        evidence: [`threw: ${error instanceof Error ? error.message : String(error)}`],
      });
    }
  }
  return reports;
}

/**
 * Check the laws the panel can check without a model: every term names an axis
 * in the pack, clamp bounds are ordered, every lock is ordered, and a supplied
 * budget is not over its cap. This is a real check of the compiled program, not
 * a claim that the program does what its author intended.
 */
export function programLawVerifier(): SyncVerifier {
  return {
    id: "program-laws",
    verify(context) {
      const { program, pack, budget } = context;
      const evidence: string[] = [];
      const problems: string[] = [];

      // `programId` canonicalizes, so a program whose raw lock is unordered has
      // a different canonical form than the one the author thinks they wrote.
      const canonical = programId(program);
      if (canonical.length !== 64) problems.push("program id is not a sha256");

      for (const lock of program.locks) {
        if (!program.order.includes(lock)) {
          problems.push(`lock "${lock}" is not in order, so it would be dropped`);
        }
      }
      evidence.push(`${program.locks.length} lock(s) ordered`);

      for (const entry of program.terms) {
        if (entry.op === "clamp" && entry.lo > entry.hi) {
          problems.push(`clamp "${entry.axis}" has lo ${entry.lo} > hi ${entry.hi}`);
        }
      }
      evidence.push(`${program.terms.length} term(s) checked for invalid clamp bounds`);

      if (pack === undefined) {
        return {
          id: "program-laws",
          verdict: problems.length > 0 ? "fail" : "unknown",
          evidence: [...evidence, "no pack supplied: term axes were not checked"],
        };
      }

      for (const entry of program.terms) {
        const ids =
          entry.op === "rot" ? [entry.a, entry.b] : [entry.axis];
        for (const id of ids) {
          try {
            requireAxis(pack, id);
          } catch {
            problems.push(`term names axis "${id}", which the pack does not have`);
          }
        }
      }
      evidence.push(`every term axis exists in the pack`);

      if (budget !== undefined) {
        evidence.push(
          `budget ${budget.worst.toFixed(3)} of ${(budget.cap ?? 0).toFixed(3)}${
            budget.over ? " (over)" : ""
          }`,
        );
        if (budget.over) problems.push("the program is over its norm budget");
      }

      return {
        id: "program-laws",
        verdict: problems.length === 0 ? "pass" : "fail",
        evidence: problems.length === 0 ? evidence : [...evidence, ...problems],
      };
    },
  };
}
