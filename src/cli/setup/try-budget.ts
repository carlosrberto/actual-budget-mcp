// Tries a budget as the server will open it, asking again for what turns out
// wrong. Whatever `setup` saves has opened here first.

import { keyConnectionProblem } from "../../actual/connection.js";
import { ActualError, type ActualErrorCode } from "../../actual/errors.js";
import type { ListedBudget } from "../../actual/types.js";
import type { BudgetToTry } from "../../principals/budget-checks.js";
import { type Questions, Stopped } from "./questions.js";

/** What tries a key, at one Actual server. Each rejects with an ActualError. */
export interface Checks {
  list(apiKey: string): Promise<readonly ListedBudget[]>;
  open(budget: BudgetToTry): Promise<void>;
}

const NO_ANSWER =
  "Actual didn't answer. Check that its server is running, and that this computer reaches it.";
const FAILED =
  "Something failed while reading the budget. This program is tested with Actual 26.12.0.";

const WHY: Readonly<Partial<Record<ActualErrorCode, string>>> = {
  "auth-failed":
    "Actual refused this key. It may be revoked, or from another Actual server.",
  "budget-not-found":
    "This key doesn't open the budget. Make one in Actual with that budget open.",
  "encryption-failed":
    "The budget needs its encryption password: the one Actual asks for when you open it on a new device.",
  "network-failure": NO_ANSWER,
  timeout: NO_ANSWER,
  "rate-limited":
    "Actual is refusing requests from this address for now: too many in a short time. Wait a minute, and try again.",
};

/**
 * What `work` gives, or the code of a failure in `answers`: something the
 * user typed is wrong, and is to be asked again. Any other failure isn't
 * their answer's fault, so the same is tried again if they want.
 */
export async function tried<T>(
  ask: Questions,
  answers: readonly ActualErrorCode[],
  work: () => Promise<T>,
): Promise<{ readonly result: T } | { readonly wrong: ActualErrorCode }> {
  for (;;) {
    try {
      return { result: await work() };
    } catch (thrown) {
      if (!(thrown instanceof ActualError)) throw thrown;
      ask.problem(WHY[thrown.code] ?? FAILED);
      if (answers.includes(thrown.code)) return { wrong: thrown.code };
      if (!(await ask.yes("Try again?", true))) throw new Stopped();
    }
  }
}

export async function askKey(
  ask: Questions,
  serverUrl: string,
): Promise<string> {
  const answer = await ask.secret({
    message: "The API key",
    problem: (typed) =>
      keyConnectionProblem({
        serverUrl,
        credential: { kind: "api-key", key: typed.trim() },
      })?.reason,
  });
  return answer.trim();
}

/** As typed: spaces may be part of it. */
export const askPassword = (ask: Questions) =>
  ask.secret({
    message: "The budget's encryption password",
    problem: (typed) =>
      typed === "" ? "Type the encryption password." : undefined,
  });

export interface Draft {
  readonly serverUrl: string;
  readonly syncId: string;
  /** What to call it here. */
  readonly label: string;
  /** Null to ask for it. */
  readonly apiKey: string | null;
  /** Null to ask for it; undefined for a budget that isn't encrypted. */
  readonly encryptionPassword: string | null | undefined;
}

/** Resolves with what opened the budget. */
export async function openBudget(
  ask: Questions,
  checks: Checks,
  { serverUrl, syncId, label, ...draft }: Draft,
): Promise<BudgetToTry> {
  let { apiKey, encryptionPassword } = draft;
  for (;;) {
    apiKey ??= await askKey(ask, serverUrl);
    if (encryptionPassword === null)
      encryptionPassword = await askPassword(ask);
    const budget: BudgetToTry = {
      apiKey,
      syncId,
      ...(encryptionPassword === undefined ? {} : { encryptionPassword }),
    };
    const outcome = await tried(
      ask,
      ["auth-failed", "budget-not-found", "encryption-failed"],
      () =>
        ask.working(
          `Opening ${label}`,
          () => checks.open(budget),
          () => `Opened ${label}`,
        ),
    );
    if ("result" in outcome) return budget;
    if (outcome.wrong === "encryption-failed") encryptionPassword = null;
    else apiKey = null;
  }
}
