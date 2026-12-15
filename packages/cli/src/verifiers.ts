/**
 * External-process verifier adapters for the `Verifier` seam.
 *
 * The seam itself is pure; running a test command or a proof checker is I/O.
 * These adapters sit at that process boundary and return `pass`, `fail` or
 * `unknown` with evidence. An exit status decides pass/fail; a missing
 * executable, a timeout or a signal leaves the question unanswered, so the
 * verdict is `unknown` and never silently a failure or a pass.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import type { Verifier, VerifierReport } from "@gimbal/core";

function firstLine(text: string): string {
  return text.split(/\r?\n/, 1)[0]?.trim() ?? "";
}

interface ProcessOptions {
  readonly id: string;
  readonly executable: string;
  readonly args: readonly string[];
  readonly timeoutMs: number;
  readonly stdin?: string;
  /** Run through a shell when the executable is a whole command string. */
  readonly shell?: boolean;
}

/** Spawn one checker and map its exit status to a verdict. */
function runProcess(options: ProcessOptions): Promise<VerifierReport> {
  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    let timer: ReturnType<typeof setTimeout>;
    const finish = (verdict: VerifierReport["verdict"], evidence: string[]): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ id: options.id, verdict, evidence });
    };
    // Only a test-runner command receives stdin. A proof checker that exits
    // before a piped stdin closes can emit EPIPE on the parent stream, which
    // is an unhandled error and turns a conformance failure into exit 1.
    const stdio: ["ignore" | "pipe", "pipe", "pipe"] = [
      options.stdin === undefined ? "ignore" : "pipe",
      "pipe",
      "pipe",
    ];
    const child =
      options.shell === true
        ? spawn(options.executable, { shell: true, stdio })
        : spawn(options.executable, [...options.args], { shell: false, stdio });
    timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish("unknown", [`timed out after ${options.timeoutMs} ms`]);
    }, options.timeoutMs);
    child.stdout?.on("data", (chunk) => {
      stdout = (stdout + String(chunk)).slice(0, 65_536);
    });
    child.stderr?.on("data", (chunk) => {
      stderr = (stderr + String(chunk)).slice(0, 65_536);
    });
    child.on("error", (error) =>
      finish("unknown", [`could not start ${options.executable}: ${error.message}`]),
    );
    child.on("close", (code, signal) => {
      if (signal !== null) {
        finish("unknown", [`killed by ${signal}`]);
      } else if (code === 0) {
        finish(
          "pass",
          ["exit 0", firstLine(stdout) || firstLine(stderr)].filter((line) => line.length > 0),
        );
      } else {
        finish(
          "fail",
          [`exit ${code ?? "unknown"}`, firstLine(stderr) || firstLine(stdout)].filter(
            (line) => line.length > 0,
          ),
        );
      }
    });
    if (options.stdin !== undefined) {
      child.stdin?.on("error", () => {});
      child.stdin?.end(options.stdin);
    }
  });
}

/**
 * A test-runner adapter: the command gets the recorded output on stdin, and
 * its exit status becomes a verdict. The command runs through a shell because
 * it is written as one string, as the CLI flag accepts it.
 */
export function runShellCommand(
  command: string,
  timeoutMs: number,
  options: { readonly id?: string; readonly stdin?: string } = {},
): Promise<VerifierReport> {
  return runProcess({
    id: options.id ?? "command",
    executable: command,
    args: [],
    timeoutMs,
    stdin: options.stdin,
    shell: true,
  });
}

export function commandVerifier(command: string, timeoutMs: number): Verifier {
  return {
    id: "command",
    verify: (context) => runShellCommand(command, timeoutMs, { stdin: context.output ?? "" }),
  };
}

export interface BendVerifierOptions {
  readonly timeoutMs: number;
  /** Recheck with the Lean-proved kernel instead of the default checker. */
  readonly verdict?: boolean;
  /** Compiler executable; `bend` on PATH by default. */
  readonly executable?: string;
}

/**
 * Bend 2 proof checker. Default runs `bend <file> --check-only`; `verdict`
 * runs `bend <file> --verdict`, which needs Lean 4.34 on PATH. The file is the
 * checker's single argument, passed without a shell.
 */
export function bendVerifier(file: string, options: BendVerifierOptions): Verifier {
  const id = "bend";
  if (!existsSync(file)) {
    return {
      id,
      verify: () => ({ id, verdict: "unknown", evidence: [`file not found: ${file}`] }),
    };
  }
  const mode = options.verdict === true ? "--verdict" : "--check-only";
  return {
    id,
    verify: async () => {
      const report = await runProcess({
        id,
        executable: options.executable ?? "bend",
        args: [file, mode],
        timeoutMs: options.timeoutMs,
      });
      return { ...report, evidence: [`mode ${mode}`, ...report.evidence] };
    },
  };
}

export interface DafnyVerifierOptions {
  readonly timeoutMs: number;
  /** Verifier executable; `dafny` on PATH by default. */
  readonly executable?: string;
}

/**
 * Dafny verifier: runs `dafny verify <file>` and treats exit 0 as verified.
 * Compilation is not requested; a proof check is the question being asked.
 */
export function dafnyVerifier(file: string, options: DafnyVerifierOptions): Verifier {
  const id = "dafny";
  if (!existsSync(file)) {
    return {
      id,
      verify: () => ({ id, verdict: "unknown", evidence: [`file not found: ${file}`] }),
    };
  }
  return {
    id,
    verify: async () => {
      const report = await runProcess({
        id,
        executable: options.executable ?? "dafny",
        args: ["verify", file],
        timeoutMs: options.timeoutMs,
      });
      return { ...report, evidence: ["mode verify", ...report.evidence] };
    },
  };
}
