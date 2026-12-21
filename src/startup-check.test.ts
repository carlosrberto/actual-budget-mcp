import { describe, expect, it } from "vitest";
import {
  ActualError,
  type ActualErrorCode,
  type BudgetReader,
  type BudgetSource,
} from "./actual/index.js";
import { ENV } from "./config.js";
import {
  checkBudget,
  checkFailureOf,
  FILE_HINTS,
  HINTS,
  hintsFor,
} from "./startup-check.js";

function sourceOpening(open: () => Promise<BudgetReader>) {
  const source: BudgetSource = { open, dispose: () => undefined };
  return { source };
}

function readerClosing(onClose: () => void): BudgetReader {
  const unused = () => Promise.reject(new Error("not read by the check"));
  return {
    accounts: unused,
    accountTotals: unused,
    format: unused,
    transactions: unused,
    close: async () => onClose(),
  };
}

describe("checkBudget", () => {
  it("opens the budget, closes it, and finds nothing wrong", async () => {
    let closed = 0;
    const { source } = sourceOpening(async () =>
      readerClosing(() => (closed += 1)),
    );
    expect(await checkBudget(source, 1000)).toBeNull();
    expect(closed).toBe(1);
  });

  it("says what the adapter refused, and which variable to check", async () => {
    const { source } = sourceOpening(async () => {
      throw new ActualError("budget-not-found");
    });
    const failure = await checkBudget(source, 1000);
    expect(failure?.code).toBe("budget-not-found");
    expect(failure?.message).toContain(
      new ActualError("budget-not-found").message,
    );
    expect(failure?.message).toContain(ENV.syncId);
  });

  it("gives up after its timeout, naming the server URL", async () => {
    const { source } = sourceOpening(() => new Promise(() => undefined));
    const failure = await checkBudget(source, 10);
    expect(failure?.code).toBe("timeout");
    expect(failure?.message).toContain(ENV.serverUrl);
    expect(failure?.message).toContain(ENV.startTimeout);
  });

  it("is a failure, not a rejection, when closing fails", async () => {
    const { source } = sourceOpening(async () => ({
      ...readerClosing(() => undefined),
      close: () => Promise.reject(new ActualError("actual-error")),
    }));
    expect((await checkBudget(source, 1000))?.code).toBe("actual-error");
  });
});

describe("checkFailureOf", () => {
  it.each<[ActualErrorCode, string]>([
    ["auth-failed", ENV.apiKey],
    ["budget-not-found", ENV.syncId],
    ["encryption-failed", ENV.encryptionPassword],
    ["network-failure", ENV.serverUrl],
    ["rate-limited", "wait"],
  ])("points %s at %s", (code, variable) => {
    const failure = checkFailureOf(new ActualError(code));
    expect(failure.code).toBe(code);
    expect(failure.message.startsWith(new ActualError(code).message)).toBe(
      true,
    );
    expect(failure.message).toContain(variable);
  });

  it("keeps the adapter's message alone where it has no hint", () => {
    expect(HINTS.closed).toBeUndefined();
    expect(checkFailureOf(new ActualError("closed")).message).toBe(
      new ActualError("closed").message,
    );
  });

  it("says nothing of an error that isn't the adapter's", () => {
    const failure = checkFailureOf(new Error("https://secret.example.test/x"));
    expect(failure.code).toBe("actual-error");
    expect(failure.message).not.toContain("secret");
  });
});

describe("hints for the principals file", () => {
  it("are chosen by form", () => {
    expect(hintsFor("one person")).toBe(HINTS);
    expect(hintsFor("principals file")).toBe(FILE_HINTS);
  });

  it.each<[ActualErrorCode, string]>([
    ["auth-failed", "apiKeyFile"],
    ["budget-not-found", "syncId"],
    ["encryption-failed", "encryptionPasswordFile"],
    ["credential-unreadable", "apiKeyFile"],
    ["network-failure", "serverUrl"],
  ])(
    "point %s at the entry's %s, not at a one-person variable",
    (code, field) => {
      const failure = checkFailureOf(new ActualError(code), FILE_HINTS);
      expect(failure.message).toContain(field);
      expect(failure.message).toContain(ENV.principalsFile);
      for (const name of [ENV.apiKey, ENV.syncId, ENV.encryptionPassword]) {
        expect(failure.message).not.toContain(name);
      }
    },
  );

  it("time out naming the entry's serverUrl", async () => {
    const { source } = sourceOpening(() => new Promise(() => undefined));
    const failure = await checkBudget(source, 10, FILE_HINTS);
    expect(failure?.message).toContain("serverUrl");
    expect(failure?.message).not.toContain(ENV.serverUrl);
  });
});
