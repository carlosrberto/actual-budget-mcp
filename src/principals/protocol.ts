// The messages between the main process and a person's worker, over
// Node's IPC channel (JSON). Plain data both ways, and checked on
// arrival: each side parses what it gets and drops what doesn't fit.
// A new read is one line in `READ_ARGS`: its name, and how its argument
// is parsed.
//
// main → worker: `init` once, with the person's spec, then `call`s, one
// at a time. worker → main: `ready` or `init-failed`, then one `result`
// or `error` per call, by id.
//
// An error crosses as its code, Actual's code and the adapter's fixed
// reason (ActualError), never as an exception's text, which may name a
// URL, a path or a credential.

import {
  ActualError,
  actualCodeOf,
  isActualErrorCode,
} from "../actual/errors.js";
import type { BudgetReader, TransactionRange } from "../actual/types.js";
import type { SecretRef } from "./map.js";

/** What a worker needs to serve one person. Secrets are refs (decision 0007). */
export interface WorkerSpec {
  readonly serverUrl: string;
  readonly syncId: string;
  readonly apiKey: SecretRef;
  readonly encryptionPassword?: SecretRef;
  /** Where the worker makes its budget copies; the main process sweeps it. */
  readonly tempRoot: string;
}

/** BudgetReader's reads: everything but `close`. */
export type ReadMethod = Exclude<keyof BudgetReader, "close">;

/** What a read is asked with: its one argument, if it takes one. */
export type ReadArg<M extends ReadMethod> = Parameters<BudgetReader[M]>[0];

/** An argument that didn't parse: the call is dropped. */
const MALFORMED = Symbol("malformed");

const nothing = (value: unknown) =>
  value === undefined ? undefined : MALFORMED;

const text = (value: unknown) =>
  typeof value === "string" ? value : MALFORMED;

/**
 * Every read a worker answers, with how its argument is checked on
 * arrival. The type makes it complete: a read added to BudgetReader
 * doesn't compile until it is here.
 */
const READ_ARGS: {
  readonly [M in ReadMethod]: (value: unknown) => ReadArg<M> | typeof MALFORMED;
} = {
  accounts: nothing,
  accountTotals: nothing,
  format: nothing,
  transactions: rangeOf,
  categoryGroups: nothing,
  payees: nothing,
  budgetMonths: nothing,
  budgetMonth: text,
  schedules: text,
};

export const READ_METHODS = Object.keys(READ_ARGS) as readonly ReadMethod[];

/** What a worker answers: BudgetSource's `open`, the reads, then `close`. */
export type Method = "open" | "close" | ReadMethod;

export type ToWorker =
  | { readonly type: "init"; readonly spec: WorkerSpec }
  | {
      readonly type: "call";
      readonly id: number;
      readonly method: Method;
      /** A read's argument, when it takes one. */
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

/** The ActualError a wire error stands for; anything odd is `actual-error`. */
export function fromWire(error: WireError): ActualError {
  if (!isActualErrorCode(error.code)) return new ActualError("actual-error");
  const actualCode = actualCodeOf({ code: error.actualCode });
  // A reason is the adapter's fixed text; bounded in case it isn't.
  const reason =
    typeof error.reason === "string" && error.reason.length <= 300
      ? error.reason
      : undefined;
  return new ActualError(error.code, {
    actualCode,
    ...(reason === undefined ? {} : { reason }),
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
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
  };
}

function rangeOf(value: unknown): TransactionRange | typeof MALFORMED {
  if (
    !isRecord(value) ||
    ![value.start, value.end, value.accountId, value.categoryId].every(
      (field) => field === undefined || typeof field === "string",
    )
  ) {
    return MALFORMED;
  }
  return {
    ...(typeof value.start === "string" ? { start: value.start } : {}),
    ...(typeof value.end === "string" ? { end: value.end } : {}),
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
  if (message.type !== "call" || !isId(message.id)) return null;
  const { id, method } = message;
  if (method === "open" || method === "close") {
    return { type: "call", id, method };
  }
  const read = READ_METHODS.find((name) => name === method);
  if (read === undefined) return null;
  const arg = READ_ARGS[read](message.arg);
  if (arg === MALFORMED) return null;
  return {
    type: "call",
    id,
    method: read,
    ...(arg === undefined ? {} : { arg }),
  };
}
