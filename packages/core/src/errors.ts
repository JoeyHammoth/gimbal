/**
 * The Gimbal error catalog.
 *
 * Every failure carries a stable code so that CI, the CLI and the Cockpit can
 * branch on it without parsing prose, and exit codes can promise something.
 * Codes are append-only: never renumber, never reuse.
 */
export type GimbalErrorCode =
  | "GIMBAL_E_DIM"
  | "GIMBAL_E_GRAM"
  | "GIMBAL_E_LOCK"
  | "GIMBAL_E_BUDGET"
  | "GIMBAL_E_PACK"
  | "GIMBAL_E_PARSE"
  | "GIMBAL_E_SCOPE"
  | "GIMBAL_E_RESPONSE"
  | "GIMBAL_E_HASH"
  | "GIMBAL_E_DOMAIN"
  | "GIMBAL_E_SIGNATURE"
  | "GIMBAL_E_BENCH";

/** A failure with a stable code, a human explanation and an optional hint. */
export class GimbalError extends Error {
  readonly code: GimbalErrorCode;
  readonly hint: string | undefined;

  constructor(code: GimbalErrorCode, message: string, hint?: string) {
    super(message);
    this.name = "GimbalError";
    this.code = code;
    this.hint = hint;
  }
}

export function fail(code: GimbalErrorCode, message: string, hint?: string): never {
  throw new GimbalError(code, message, hint);
}

/** Narrow an unknown thrown value to a GimbalError without unsafe casts. */
export function isGimbalError(value: unknown): value is GimbalError {
  return value instanceof GimbalError;
}
