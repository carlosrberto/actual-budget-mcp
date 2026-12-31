// The messages between the main process and a person's worker, over
// Node's IPC channel (JSON). Plain data both ways, and checked on
// arrival: each side parses what it gets and drops what doesn't fit.
// A new read is one line in `READS`: its name, and how its argument is
// parsed. A change says that itself (src/actual/change-kinds/).
//
// main → worker: `init` once, with the person's spec, then `call`s, one
// at a time. worker → main: `ready` or `init-failed`, then one `result`
// or `error` per call, by id. Or one question instead, before anyone has a
// budget: main → worker `list-budgets`, worker → main `budgets`.
//
// An error crosses as its code, Actual's code and the adapter's fixed
// reason (ActualError), never as an exception's text, which may name a
// URL, a path or a credential.

import { MAX_APPLYING_REASON } from "../actual/automation-rules.js";
import {
  applyingFrom,
  askedFrom,
} from "../actual/change-kinds/automation-args.js";
import {
  type ChangeMethod,
  changeKind,
  isChangeMethod,
} from "../actual/change-kinds/index.js";
import {
  ActualError,
  actualCodeOf,
  isActualErrorCode,
} from "../actual/errors.js";
import { isRecord, MALFORMED } from "../actual/plain-data.js";
import type {
  BudgetReader,
  ListedBudget,
  TransactionRange,
} from "../actual/types.js";
import type { SecretRef } from "./map.js";

/** What a worker needs to serve one person. Secrets are refs (decision 0007). */
export interface WorkerSpec {
  readonly serverUrl: string;
  readonly syncId: string;
  readonly apiKey: SecretRef;
  readonly encryptionPassword?: SecretRef;
  /** Where the worker makes its budget copies; the main process sweeps it. */
  readonly tempRoot: string;
  /**
   * Set only for a worker started to make a change (decision 0019): any
   * other refuses one, whatever it is sent.
   */
  readonly writes?: true;
}

/** What a worker needs to say which budgets a key opens. */
export type ListSpec = Pick<WorkerSpec, "serverUrl" | "apiKey" | "tempRoot">;

/** BudgetReader's reads: everything but `close`. */
export type ReadMethod = Exclude<keyof BudgetReader, "close">;

/** What a read is asked with: its one argument, if it takes one. */
export type ReadArg<M extends ReadMethod> = Parameters<BudgetReader[M]>[0];

const nothing = (value: unknown) =>
  value === undefined ? undefined : MALFORMED;

const text = (value: unknown) =>
  typeof value === "string" ? value : MALFORMED;

const texts = (value: unknown): readonly string[] | typeof MALFORMED =>
  Array.isArray(value) && value.every((item) => typeof item === "string")
    ? value
    : MALFORMED;

/** A read, as the wire needs it. */
interface ReadKind<M extends ReadMethod> {
  /** Its argument, checked on arrival. */
  readonly parse: (value: unknown) => ReadArg<M> | typeof MALFORMED;
  /** How long the reason of its refusal may be, as a change's (`ChangeKind`). */
  readonly maxReason?: number;
}

/**
 * Every read a worker answers. The type makes it complete: a read added to
 * BudgetReader doesn't compile until it is here.
 */
const READS: { readonly [M in ReadMethod]: ReadKind<M> } = {
  accounts: { parse: nothing },
  accountTotals: { parse: nothing },
  format: { parse: nothing },
  transactions: { parse: rangeOf },
  categoryGroups: { parse: nothing },
  deletedCategories: { parse: nothing },
  deletedCategoryGroups: { parse: nothing },
  deletedPayees: { parse: texts },
  payees: { parse: nothing },
  rules: { parse: nothing },
  budgetMonths: { parse: nothing },
  budgetMonth: { parse: text },
  schedules: { parse: text },
  automations: { parse: askedFrom },
  rehearseAutomations: { parse: applyingFrom, maxReason: MAX_APPLYING_REASON },
  accountReconciliation: { parse: text },
};

const isReadMethod = (name: unknown): name is ReadMethod =>
  typeof name === "string" && Object.hasOwn(READS, name);

/** What a worker answers: `open`, the reads, a change, then `close`. */
export type Method = "open" | "close" | ReadMethod | ChangeMethod;

export type ToWorker =
  | { readonly type: "init"; readonly spec: WorkerSpec }
  /** Instead of `init`: answered with `budgets` or `init-failed`. */
  | { readonly type: "list-budgets"; readonly spec: ListSpec }
  | {
      readonly type: "call";
      readonly id: number;
      readonly method: Method;
      /** A read's argument, when it takes one, or a change's. */
      readonly arg?: unknown;
    };

export interface WireError {
  readonly code: string;
  readonly actualCode?: string;
  readonly reason?: string;
}

export type FromWorker =
  | { readonly type: "ready" }
  | { readonly type: "init-failed"; readonly error: WireError }
  | { readonly type: "budgets"; readonly budgets: readonly ListedBudget[] }
  | { readonly type: "result"; readonly id: number; readonly value: unknown }
  | { readonly type: "error"; readonly id: number; readonly error: WireError };

/** What a failure becomes on the wire: an ActualError's parts, or a generic one. */
export function toWire(thrown: unknown): WireError {
  if (!(thrown instanceof ActualError)) return { code: "actual-error" };
  return {
    code: thrown.code,
    ...(thrown.actualCode === undefined
      ? {}
      : { actualCode: thrown.actualCode }),
    ...(thrown.reason === undefined ? {} : { reason: thrown.reason }),
  };
}

/** The longest reason taken: a longer one can't be the adapter's fixed text. */
const MAX_REASON = 300;

/** What names many rows in its refusal says that it needs more. */
function maxReasonOf(method: Method | undefined): number {
  const own = isChangeMethod(method)
    ? changeKind(method).maxReason
    : isReadMethod(method)
      ? READS[method].maxReason
      : undefined;
  return own ?? MAX_REASON;
}

/**
 * The ActualError a wire error stands for; anything odd is `actual-error`.
 * `method` is the call it answers, if it answers one.
 */
export function fromWire(error: WireError, method?: Method): ActualError {
  if (!isActualErrorCode(error.code)) return new ActualError("actual-error");
  const actualCode = actualCodeOf({ code: error.actualCode });
  // A reason is the adapter's fixed text; bounded in case it isn't.
  const reason =
    typeof error.reason === "string" &&
    error.reason.length <= maxReasonOf(method)
      ? error.reason
      : undefined;
  return new ActualError(error.code, {
    actualCode,
    ...(reason === undefined ? {} : { reason }),
  });
}

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function wireErrorOf(value: unknown): WireError | null {
  if (!isRecord(value) || typeof value.code !== "string") return null;
  return {
    code: value.code,
    ...(typeof value.actualCode === "string"
      ? { actualCode: value.actualCode }
      : {}),
    ...(typeof value.reason === "string" ? { reason: value.reason } : {}),
  };
}

/** A message from a worker, or null when it isn't one. */
export function parseFromWorker(message: unknown): FromWorker | null {
  if (!isRecord(message)) return null;
  switch (message.type) {
    case "ready":
      return { type: "ready" };
    case "init-failed": {
      const error = wireErrorOf(message.error);
      return error === null ? null : { type: "init-failed", error };
    }
    case "budgets": {
      const { budgets } = message;
      return Array.isArray(budgets) && budgets.every(isListedBudget)
        ? { type: "budgets", budgets }
        : null;
    }
    case "result":
      return isId(message.id)
        ? { type: "result", id: message.id, value: message.value }
        : null;
    case "error": {
      const error = wireErrorOf(message.error);
      return isId(message.id) && error !== null
        ? { type: "error", id: message.id, error }
        : null;
    }
    default:
      return null;
  }
}

function secretRefOf(value: unknown): SecretRef | null {
  if (!isRecord(value)) return null;
  if (typeof value.file === "string" && !("value" in value)) {
    return { file: value.file };
  }
  if (typeof value.value === "string" && !("file" in value)) {
    return { value: value.value };
  }
  return null;
}

function isListedBudget(value: unknown): value is ListedBudget {
  return (
    isRecord(value) &&
    typeof value.syncId === "string" &&
    typeof value.name === "string" &&
    typeof value.encrypted === "boolean"
  );
}

function listSpecOf(value: unknown): ListSpec | null {
  if (!isRecord(value)) return null;
  const { serverUrl, tempRoot } = value;
  const apiKey = secretRefOf(value.apiKey);
  return typeof serverUrl === "string" &&
    typeof tempRoot === "string" &&
    apiKey !== null
    ? { serverUrl, tempRoot, apiKey }
    : null;
}

function specOf(value: unknown): WorkerSpec | null {
  if (!isRecord(value)) return null;
  const apiKey = secretRefOf(value.apiKey);
  const encryptionPassword =
    value.encryptionPassword === undefined
      ? undefined
      : secretRefOf(value.encryptionPassword);
  if (
    typeof value.serverUrl !== "string" ||
    typeof value.syncId !== "string" ||
    typeof value.tempRoot !== "string" ||
    !(value.writes === undefined || value.writes === true) ||
    apiKey === null ||
    encryptionPassword === null
  ) {
    return null;
  }
  return {
    serverUrl: value.serverUrl,
    syncId: value.syncId,
    apiKey,
    ...(encryptionPassword === undefined ? {} : { encryptionPassword }),
    tempRoot: value.tempRoot,
    ...(value.writes === true ? { writes: true } : {}),
  };
}

function rangeOf(value: unknown): TransactionRange | typeof MALFORMED {
  if (
    !isRecord(value) ||
    ![value.start, value.end, value.accountId, value.categoryId].every(
      (field) => field === undefined || typeof field === "string",
    ) ||
    !(value.whole === undefined || value.whole === true)
  ) {
    return MALFORMED;
  }
  return {
    ...(typeof value.start === "string" ? { start: value.start } : {}),
    ...(typeof value.end === "string" ? { end: value.end } : {}),
    ...(value.whole === true ? { whole: true } : {}),
    ...(typeof value.accountId === "string"
      ? { accountId: value.accountId }
      : {}),
    ...(typeof value.categoryId === "string"
      ? { categoryId: value.categoryId }
      : {}),
  };
}

/** A message from the main process, or null when it isn't one. */
export function parseToWorker(message: unknown): ToWorker | null {
  if (!isRecord(message)) return null;
  if (message.type === "init") {
    const spec = specOf(message.spec);
    return spec === null ? null : { type: "init", spec };
  }
  if (message.type === "list-budgets") {
    const spec = listSpecOf(message.spec);
    return spec === null ? null : { type: "list-budgets", spec };
  }
  if (message.type !== "call" || !isId(message.id)) return null;
  const { id, method } = message;
  if (method === "open" || method === "close") {
    return { type: "call", id, method };
  }
  if (!isReadMethod(method) && !isChangeMethod(method)) return null;
  const arg = isChangeMethod(method)
    ? changeKind(method).parse(message.arg)
    : READS[method].parse(message.arg);
  if (arg === MALFORMED) return null;
  return {
    type: "call",
    id,
    method,
    ...(arg === undefined ? {} : { arg }),
  };
}
