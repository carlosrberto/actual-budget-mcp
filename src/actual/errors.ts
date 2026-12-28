// Errors the adapter throws. Their messages are fixed strings chosen
// here, never text taken from Actual's library or server: those can
// name a URL, a budget or a file path, and a future release could add a
// credential. Two refusals put numbers of the budget in one, as the person
// must see the difference: to reconcile an account, its balances, a count and
// an instant (reconcile-rules.ts); to set or move what is budgeted, the
// amounts there are (budget-rules.ts). The log has an error's code alone.
// What Actual said is kept only as a short code, and only if it looks like
// one.

export type ActualErrorCode =
  /** The connection was refused before reaching Actual. */
  | "invalid-connection"
  /** A read or a change was asked with something it can't take. */
  | "invalid-request"
  /** Actual refused the credential. */
  | "auth-failed"
  /** The server can't be reached, or answered with something else. */
  | "network-failure"
  /** The server refuses this address for now: too many requests in a short time. */
  | "rate-limited"
  /** No budget with that sync id is reachable with this credential. */
  | "budget-not-found"
  /** The budget is encrypted and the encryption password is missing or wrong. */
  | "encryption-failed"
  /** A read named something the budget doesn't have. */
  | "not-found"
  /** Another person's budget source already claimed this process. */
  | "process-claimed"
  /** A reader is already open; Actual's library holds one budget per process. */
  | "already-open"
  /** The reader was closed. */
  | "closed"
  /** This person's budget may not be changed (decision 0019). */
  | "writes-off"
  /** What a change was to replace isn't there any more. */
  | "changed-since"
  /** An account's cleared balance isn't the bank's: it can't be reconciled. */
  | "balances-differ"
  /** A change was sent, and Actual's server didn't confirm that it has it. */
  | "write-unconfirmed"
  /** Anything else Actual's library threw. */
  | "actual-error"
  // Raised by a budget source over a worker process (src/principals/),
  // which is a BudgetSource like this adapter's and fails the same way.
  /** A worker could not read the person's credential from its file. */
  | "credential-unreadable"
  /** The person's worker process stopped before it answered. */
  | "worker-failed"
  /** The person's worker did not answer in time, and was stopped. */
  | "timeout"
  /** Too many of the person's reads are already waiting their turn. */
  | "busy";

const MESSAGES: Record<ActualErrorCode, string> = {
  "invalid-connection": "The Actual connection is invalid.",
  "invalid-request": "The request is invalid.",
  "auth-failed": "Actual refused the credential.",
  "network-failure": "The Actual server could not be reached.",
  "rate-limited":
    "The Actual server is refusing requests from this address for now: too many in a short time.",
  "budget-not-found":
    "No budget with that sync id is reachable with this credential.",
  "encryption-failed": "The budget's encryption password is missing or wrong.",
  "not-found": "The budget has no such item.",
  "process-claimed": "This process already serves another Actual connection.",
  "already-open": "A budget is already open in this process.",
  closed: "The budget was closed.",
  "writes-off": "Changes to this budget are not turned on.",
  "changed-since": "The budget has changed since: nothing was written.",
  "balances-differ":
    "The account's cleared balance isn't the bank's: nothing was locked, and its last reconciled date stays.",
  "write-unconfirmed":
    "Actual's server did not confirm the change, so it may or may not be saved. Repeat exactly the same call to find out: it is never saved twice.",
  "actual-error": "Actual's library failed.",
  "credential-unreadable": "The person's credential could not be read.",
  "worker-failed": "The worker reading this budget stopped unexpectedly.",
  timeout: "The worker reading this budget did not answer in time.",
  busy: "Too many reads of this budget are already waiting.",
};

/** Whether a value is one of the codes above (for one that came over IPC). */
export function isActualErrorCode(value: unknown): value is ActualErrorCode {
  return typeof value === "string" && Object.hasOwn(MESSAGES, value);
}

export class ActualError extends Error {
  override readonly name = "ActualError";
  readonly code: ActualErrorCode;
  /** Actual's own failure code, when it gave one (e.g. `invalid-password`). */
  readonly actualCode: string | undefined;
  /** The fixed sentence after the code's message, if any: kept to rebuild the error across IPC. */
  readonly reason: string | undefined;

  constructor(
    code: ActualErrorCode,
    detail?: { actualCode?: string | undefined; reason?: string },
  ) {
    super(
      detail?.reason ? `${MESSAGES[code]} ${detail.reason}` : MESSAGES[code],
    );
    this.code = code;
    this.actualCode = detail?.actualCode;
    this.reason = detail?.reason || undefined;
  }
}

/** A code Actual attached to an error, if it is a short lowercase slug. */
export function actualCodeOf(thrown: unknown): string | undefined {
  if (typeof thrown !== "object" || thrown === null || !("code" in thrown))
    return undefined;
  const { code } = thrown;
  return typeof code === "string" && /^[a-z][a-z0-9-]{0,63}$/.test(code)
    ? code
    : undefined;
}

/**
 * Maps what Actual threw while opening a budget to an ActualError.
 * Codes read in @actual-app/api 26.12.0 (dist/index.js): `init` tags
 * sign-in failures with the server's reason (`invalid-password`, ...)
 * or `token-expired` / `network-failure`; `api/download-budget` tags
 * `network-failure`, `budget-not-found`, `missing-key` and the key
 * test's reason (`network`, `decrypt-failure`, `old-key-style`);
 * download failures carry their `reason` (`network`,
 * `download-failure`, ...).
 */
export function toOpenError(thrown: unknown): ActualError {
  if (thrown instanceof ActualError) return thrown;
  const actualCode = actualCodeOf(thrown);
  switch (actualCode) {
    case "invalid-password":
    case "unauthorized":
    case "token-expired":
    case "user-not-found":
    case "invalid-header":
      return new ActualError("auth-failed", { actualCode });
    case "network-failure":
    case "network":
    case "download-failure":
      return new ActualError("network-failure", { actualCode });
    case "too-many-requests":
      return new ActualError("rate-limited", { actualCode });
    case "budget-not-found":
    case "file-access-denied":
      return new ActualError("budget-not-found", { actualCode });
    case "missing-key":
    case "decrypt-failure":
    case "old-key-style":
      return new ActualError("encryption-failed", { actualCode });
    default:
      return new ActualError("actual-error", { actualCode });
  }
}
