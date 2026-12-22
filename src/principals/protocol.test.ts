// The IPC messages: an error crosses as its parts and comes back the
// same, anything else as a generic failure; a malformed message is
// dropped on either side.

import { describe, expect, it } from "vitest";
import { ActualError } from "../actual/errors.js";
import {
  fromWire,
  parseFromWorker,
  parseToWorker,
  toWire,
} from "./protocol.js";

const SPEC = {
  serverUrl: "https://actual.example.test",
  syncId: "sync-user",
  apiKey: { file: "/secrets/user" },
  tempRoot: "/tmp",
};

describe("errors on the wire", () => {
  it("keep an adapter error's code, Actual's code and its reason", () => {
    const error = new ActualError("rate-limited", {
      actualCode: "too-many-requests",
      reason: "It asks to wait 30 seconds.",
    });
    const back = fromWire(toWire(error));
    expect(back).toBeInstanceOf(ActualError);
    expect(back.code).toBe("rate-limited");
    expect(back.actualCode).toBe("too-many-requests");
    expect(back.message).toBe(error.message);
  });

  it("carry nothing of an error that isn't the adapter's", () => {
    const wire = toWire(new Error("https://secret.example.test/x"));
    expect(wire).toEqual({ code: "actual-error" });
  });

  it("come back as a generic failure when the code is unknown", () => {
    expect(fromWire({ code: "rm -rf" }).code).toBe("actual-error");
  });

  it("drop a reason that is too long, and an Actual code that isn't a slug", () => {
    const back = fromWire({
      code: "auth-failed",
      actualCode: "Not A Code",
      reason: "x".repeat(301),
    });
    expect(back.message).toBe(new ActualError("auth-failed").message);
    expect(back.actualCode).toBeUndefined();
  });
});

describe("parseToWorker", () => {
  it("takes an init with file refs, or value refs", () => {
    expect(parseToWorker({ type: "init", spec: SPEC })).toEqual({
      type: "init",
      spec: SPEC,
    });
    const valued = {
      ...SPEC,
      apiKey: { value: "k" },
      encryptionPassword: { value: "p" },
    };
    expect(parseToWorker({ type: "init", spec: valued })).toEqual({
      type: "init",
      spec: valued,
    });
  });

  it.each([
    ["no spec", { type: "init" }],
    [
      "a ref with both",
      { type: "init", spec: { ...SPEC, apiKey: { file: "a", value: "b" } } },
    ],
    ["no temp root", { type: "init", spec: { ...SPEC, tempRoot: undefined } }],
    ["an unknown method", { type: "call", id: 1, method: "write" }],
    [
      "a read without its argument",
      { type: "call", id: 1, method: "budgetMonth" },
    ],
    [
      "an argument of another type",
      { type: "call", id: 1, method: "schedules", arg: 20261231 },
    ],
    [
      "an argument to a read that takes none",
      { type: "call", id: 1, method: "accounts", arg: "a" },
    ],
    ["no id", { type: "call", method: "open" }],
    [
      "transactions without a range",
      { type: "call", id: 1, method: "transactions" },
    ],
    ["a string", "open"],
  ])("drops %s", (_, message) => {
    expect(parseToWorker(message)).toBeNull();
  });

  it("takes a transactions call with its range", () => {
    expect(
      parseToWorker({
        type: "call",
        id: 3,
        method: "transactions",
        arg: {
          start: "2026-01-01",
          end: "2026-01-31",
          accountId: "a",
          categoryId: "c",
        },
      }),
    ).toEqual({
      type: "call",
      id: 3,
      method: "transactions",
      arg: {
        start: "2026-01-01",
        end: "2026-01-31",
        accountId: "a",
        categoryId: "c",
      },
    });
  });
});

describe("parseFromWorker", () => {
  it("takes each kind of answer", () => {
    expect(parseFromWorker({ type: "ready" })).toEqual({ type: "ready" });
    expect(parseFromWorker({ type: "result", id: 1, value: [1] })).toEqual({
      type: "result",
      id: 1,
      value: [1],
    });
    expect(
      parseFromWorker({ type: "error", id: 2, error: { code: "closed" } }),
    ).toEqual({ type: "error", id: 2, error: { code: "closed" } });
    expect(
      parseFromWorker({ type: "init-failed", error: { code: "auth-failed" } }),
    ).toEqual({ type: "init-failed", error: { code: "auth-failed" } });
  });

  it.each([
    ["no type", { id: 1 }],
    ["an error without a code", { type: "error", id: 1, error: {} }],
    ["a result without an id", { type: "result", value: 1 }],
    ["null", null],
  ])("drops %s", (_, message) => {
    expect(parseFromWorker(message)).toBeNull();
  });
});
