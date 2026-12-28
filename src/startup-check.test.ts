import { describe, expect, it } from "vitest";
import {
  ActualError,
  type ActualErrorCode,
  type BudgetReader,
  type BudgetSource,
} from "./actual/index.js";
import { ENV } from "./config.js";
import {
  checkBudgets,
  checkFailureOf,
  FILE_HINTS,
  HINTS,
  hintsFor,
} from "./startup-check.js";
import { fakeReader } from "./testing/fake-reader.js";

function sourceOpening(open: () => Promise<BudgetReader>) {
  const source: BudgetSource = { open, dispose: () => undefined };
  return { source };
}

function readerClosing(onClose: () => void): BudgetReader {
  return fakeReader({ close: async () => onClose() });
}

describe("checkBudgets", () => {
  it("opens the budget, closes it, and finds nothing wrong", async () => {
    let closed = 0;
    const { source } = sourceOpening(async () =>
      readerClosing(() => (closed += 1)),
    );
    expect(await checkBudgets([source], 1000)).toBeNull();
    expect(closed).toBe(1);
  });

  it("says what the adapter refused, and which variable to check", async () => {
    const { source } = sourceOpening(async () => {
      throw new ActualError("budget-not-found");
    });
    const failure = await checkBudgets([source], 1000);
    expect(failure?.code).toBe("budget-not-found");
    expect(failure?.message).toContain(
      new ActualError("budget-not-found").message,
    );
    expect(failure?.message).toContain(ENV.syncId);
  });

  it("gives up after its timeout, naming the server URL", async () => {
    const { source } = sourceOpening(() => new Promise(() => undefined));
    const failure = await checkBudgets([source], 10);
    expect(failure?.code).toBe("timeout");
    expect(failure?.message).toContain(ENV.serverUrl);
    expect(failure?.message).toContain(ENV.startTimeout);
  });

  it("is a failure, not a rejection, when closing fails", async () => {
    const { source } = sourceOpening(async () => ({
      ...readerClosing(() => undefined),
      close: () => Promise.reject(new ActualError("actual-error")),
    }));
    expect((await checkBudgets([source], 1000))?.code).toBe("actual-error");
  });
});

describe("checkBudgets, with several", () => {
  const opens = () =>
    sourceOpening(async () => readerClosing(() => undefined)).source;
  const fails = () =>
    sourceOpening(async () => {
      throw new ActualError("auth-failed");
    }).source;

  it("opens every one of them, one after another", async () => {
    let open = 0;
    let most = 0;
    let closed = 0;
    const counted = () =>
      sourceOpening(async () => {
        open += 1;
        most = Math.max(most, open);
        return readerClosing(() => {
          open -= 1;
          closed += 1;
        });
      }).source;
    const sources = [counted(), counted(), counted()];
    expect(await checkBudgets(sources, 1000)).toBeNull();
    expect({ most, closed }).toEqual({ most: 1, closed: 3 });
  });

  it("says which one failed by its place, as the log can't have its name", async () => {
    const failure = await checkBudgets([opens(), fails()], 1000, FILE_HINTS);
    expect(failure).toMatchObject({ code: "auth-failed", index: 1 });
    expect(failure?.message).toMatch(/It is budgets\[1\] in the entry\.$/);
    // With one there is no list to look in.
    const only = await checkBudgets([fails()], 1000, FILE_HINTS);
    expect(only?.message).not.toContain("budgets[");
  });

  it("gives them one limit together, and says which it was at", async () => {
    const { source: hangs } = sourceOpening(() => new Promise(() => undefined));
    const failure = await checkBudgets([opens(), hangs], 20);
    expect(failure).toMatchObject({ code: "timeout", index: 1 });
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
    const failure = await checkBudgets([source], 10, FILE_HINTS);
    expect(failure?.message).toContain("serverUrl");
    expect(failure?.message).not.toContain(ENV.serverUrl);
  });
});
