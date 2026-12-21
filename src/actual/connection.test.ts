import { describe, expect, it } from "vitest";
import { connectionProblem, normalizedServerUrl } from "./connection.js";
import type { ActualConnection } from "./types.js";

const KEY = `actual_${"A".repeat(43)}`;
const GOOD: ActualConnection = {
  serverUrl: "https://actual.example.test/",
  credential: { kind: "api-key", key: KEY },
  syncId: "00000000-0000-4000-8000-000000000000",
};

describe("connectionProblem", () => {
  it("finds none in a well-formed connection", () => {
    expect(connectionProblem(GOOD)).toBeNull();
    expect(
      connectionProblem({ ...GOOD, serverUrl: "http://192.168.1.20:5006" }),
    ).toBeNull();
    // The server accepts any id of its shape, not only UUIDs.
    expect(connectionProblem({ ...GOOD, syncId: "old_style-id" })).toBeNull();
  });

  it.each([
    ["no scheme", "actual.example.test", "http:// or https://"],
    ["no URL", "not a url", "http:// or https://"],
    ["another scheme", "ftp://actual.example.test", "http:// or https://"],
    [
      "user info",
      `https://user:${KEY}@actual.example.test`,
      "a user or password",
    ],
    ["a query", `https://actual.example.test/?token=${KEY}`, "a query"],
    ["a fragment", "https://actual.example.test/#x", "a fragment"],
  ])("finds the server URL with %s wrong", (_, serverUrl, says) => {
    const problem = connectionProblem({ ...GOOD, serverUrl });
    expect(problem?.field).toBe("serverUrl");
    expect(problem?.reason).toContain(says);
    expect(problem?.reason).not.toContain(KEY);
  });

  it.each([
    ["too short", "actual_short"],
    ["no prefix", "A".repeat(50)],
    ["a character outside base64url", `actual_${"A".repeat(42)}=`],
    ["quotes around it", `"${KEY}"`],
  ])("finds the API key %s", (_, key) => {
    const problem = connectionProblem({
      ...GOOD,
      credential: { kind: "api-key", key },
    });
    expect(problem?.field).toBe("credential");
    expect(problem?.reason).toContain("Settings, General, Security, API keys");
    expect(problem?.reason).not.toContain(key);
  });

  it("refuses a password credential, saying why", () => {
    const problem = connectionProblem({
      ...GOOD,
      credential: { kind: "password", password: "invented-password" },
    } as unknown as ActualConnection);
    expect(problem?.field).toBe("credential");
    expect(problem?.reason).toContain("opens every budget on the server");
  });

  it.each([
    ["blank", "  "],
    ["a space inside", "My Budget"],
    ["a slash", "../group"],
  ])("finds the sync id %s", (_, syncId) => {
    const problem = connectionProblem({ ...GOOD, syncId });
    expect(problem?.field).toBe("syncId");
    expect(problem?.reason).toContain("Settings, Advanced");
  });
});

describe("normalizedServerUrl", () => {
  it("drops trailing slashes and keeps a path", () => {
    expect(normalizedServerUrl("https://actual.example.test/")).toBe(
      "https://actual.example.test",
    );
    expect(normalizedServerUrl("https://example.test/actual//")).toBe(
      "https://example.test/actual",
    );
  });
});
