// The messages between the main process and a person's worker, over
// Node's IPC channel (JSON). Plain data both ways, and checked on
// arrival: each side parses what it gets and drops what doesn't fit.
// A new read is one line in `READ_ARGS`, and a new change one in
// `CHANGE_ARGS`: its name, and how its argument is parsed.
//
// main → worker: `init` once, with the person's spec, then `call`s, one
// at a time. worker → main: `ready` or `init-failed`, then one `result`
// or `error` per call, by id. Or one question instead, before anyone has a
// budget: main → worker `list-budgets`, worker → main `budgets`.
//
// An error crosses as its code, Actual's code and the adapter's fixed
// reason (ActualError), never as an exception's text, which may name a
// URL, a path or a credential.

import {
  ActualError,
  actualCodeOf,
  isActualErrorCode,
} from "../actual/errors.js";
import type {
  BudgetChanges,
  BudgetReader,
  CategoryChange,
  ListedBudget,
  NewPart,
  NewTransaction,
  NewTransfer,
  TransactionFields,
  TransactionRange,
  TransactionRemoval,
  TransactionState,
  TransactionUpdate,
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

export type ChangeMethod = keyof BudgetChanges;

export type ChangeArg<M extends ChangeMethod> = Parameters<BudgetChanges[M]>[0];

/** Every change a worker started for one takes, checked in the same way. */
const CHANGE_ARGS: {
  readonly [M in ChangeMethod]: (
    value: unknown,
  ) => ChangeArg<M> | typeof MALFORMED;
} = {
  createTransaction: newTransactionOf,
  createTransfer: newTransferOf,
  setCategory: categoryChangeOf,
  updateTransaction: updateOf,
  deleteTransaction: removalOf,
};

const CHANGE_METHODS = Object.keys(CHANGE_ARGS) as readonly ChangeMethod[];

export function isChangeMethod(method: Method): method is ChangeMethod {
  return Object.hasOwn(CHANGE_ARGS, method);
}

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

const isTextOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

function payeeOf(value: unknown): NewTransaction["payee"] | typeof MALFORMED {
  if (value === null) return null;
  if (!isRecord(value)) return MALFORMED;
  if (typeof value.id === "string") return { id: value.id };
  if (typeof value.newName === "string") return { newName: value.newName };
  return MALFORMED;
}

function newTransactionOf(value: unknown): NewTransaction | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { id, accountId, date, amount, categoryId, notes, cleared } = value;
  const payee = payeeOf(value.payee);
  const parts = value.parts === undefined ? undefined : partsOf(value.parts);
  if (
    typeof id !== "string" ||
    typeof accountId !== "string" ||
    typeof date !== "string" ||
    typeof amount !== "number" ||
    typeof cleared !== "boolean" ||
    !isTextOrNull(categoryId) ||
    !isTextOrNull(notes) ||
    payee === MALFORMED ||
    parts === MALFORMED
  ) {
    return MALFORMED;
  }
  return {
    id,
    accountId,
    date,
    amount,
    payee,
    categoryId,
    notes,
    cleared,
    ...(parts === undefined ? {} : { parts }),
  };
}

function partOf(value: unknown): NewPart | null {
  if (!isRecord(value)) return null;
  const { id, amount, categoryId, notes } = value;
  return typeof id === "string" &&
    typeof amount === "number" &&
    typeof categoryId === "string" &&
    isTextOrNull(notes)
    ? { id, amount, categoryId, notes }
    : null;
}

/** All of the parts, or none: a split short of one would be another split. */
function partsOf(value: unknown): readonly NewPart[] | typeof MALFORMED {
  if (!Array.isArray(value)) return MALFORMED;
  const parts = value.map(partOf).filter((part) => part !== null);
  return parts.length === value.length ? parts : MALFORMED;
}

function newTransferOf(value: unknown): NewTransfer | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { fromId, toId, fromAccountId, toAccountId, date, amount } = value;
  const { categoryId, notes, cleared } = value;
  return typeof fromId === "string" &&
    typeof toId === "string" &&
    typeof fromAccountId === "string" &&
    typeof toAccountId === "string" &&
    typeof date === "string" &&
    typeof amount === "number" &&
    typeof cleared === "boolean" &&
    isTextOrNull(categoryId) &&
    isTextOrNull(notes)
    ? {
        fromId,
        toId,
        fromAccountId,
        toAccountId,
        date,
        amount,
        categoryId,
        notes,
        cleared,
      }
    : MALFORMED;
}

function categoryChangeOf(value: unknown): CategoryChange | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { transactionId, from, to } = value;
  return typeof transactionId === "string" &&
    isTextOrNull(from) &&
    isTextOrNull(to)
    ? { transactionId, from, to }
    : MALFORMED;
}

function stateOf(value: unknown): TransactionState | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { accountId, date, amount, payeeId, categoryId, notes } = value;
  return typeof accountId === "string" &&
    typeof date === "string" &&
    typeof amount === "number" &&
    isTextOrNull(payeeId) &&
    isTextOrNull(categoryId) &&
    isTextOrNull(notes)
    ? { accountId, date, amount, payeeId, categoryId, notes }
    : MALFORMED;
}

function fieldsOf(value: unknown): TransactionFields | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { accountId, date, amount, notes } = value;
  const payee = value.payee === undefined ? undefined : payeeOf(value.payee);
  if (
    !(accountId === undefined || typeof accountId === "string") ||
    !(date === undefined || typeof date === "string") ||
    !(amount === undefined || typeof amount === "number") ||
    !(notes === undefined || isTextOrNull(notes)) ||
    payee === MALFORMED
  ) {
    return MALFORMED;
  }
  return {
    ...(accountId === undefined ? {} : { accountId }),
    ...(date === undefined ? {} : { date }),
    ...(amount === undefined ? {} : { amount }),
    ...(payee === undefined ? {} : { payee }),
    ...(notes === undefined ? {} : { notes }),
  };
}

function removalOf(value: unknown): TransactionRemoval | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { transactionId } = value;
  const current = stateOf(value.current);
  return typeof transactionId === "string" && current !== MALFORMED
    ? { transactionId, current }
    : MALFORMED;
}

function updateOf(value: unknown): TransactionUpdate | typeof MALFORMED {
  const removal = removalOf(value);
  if (removal === MALFORMED || !isRecord(value)) return MALFORMED;
  const to = fieldsOf(value.to);
  return to === MALFORMED ? MALFORMED : { ...removal, to };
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
  const known = [...READ_METHODS, ...CHANGE_METHODS].find(
    (name) => name === method,
  );
  if (known === undefined) return null;
  const arg = { ...READ_ARGS, ...CHANGE_ARGS }[known](message.arg);
  if (arg === MALFORMED) return null;
  return {
    type: "call",
    id,
    method: known,
    ...(arg === undefined ? {} : { arg }),
  };
}
