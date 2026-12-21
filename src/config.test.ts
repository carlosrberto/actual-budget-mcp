import { describe, expect, it } from "vitest";
import { ConfigError, connectionFromEnv, ENV, forgetEnv } from "./config.js";

const KEY = `actual_${"B".repeat(43)}`;
const FULL = {
  [ENV.serverUrl]: "https://actual.example.test",
  [ENV.apiKey]: KEY,
  [ENV.syncId]: "00000000-0000-4000-8000-000000000000",
};

describe("connectionFromEnv", () => {
  it("reads the connection", () => {
    expect(connectionFromEnv(FULL)).toEqual({
      serverUrl: "https://actual.example.test",
      credential: { kind: "api-key", key: KEY },
      syncId: "00000000-0000-4000-8000-000000000000",
    });
  });

  it("takes the encryption password when set", () => {
    expect(
      connectionFromEnv({ ...FULL, [ENV.encryptionPassword]: "pw" }),
    ).toMatchObject({ encryptionPassword: "pw" });
  });

  it.each([ENV.serverUrl, ENV.apiKey, ENV.syncId])(
    "refuses to start without %s, naming it and no value",
    (name) => {
      const error = (() => {
        try {
          connectionFromEnv({ ...FULL, [name]: " " });
        } catch (thrown) {
          return thrown as Error;
        }
        throw new Error("expected a refusal");
      })();
      expect(error).toBeInstanceOf(ConfigError);
      expect(error.message).toContain(name);
      expect(error.message).not.toContain(KEY);
    },
  );

  it.each([
    ["empty", ""],
    ["blank", " \t "],
  ])("refuses an encryption password that is set but %s", (_, value) => {
    expect(() =>
      connectionFromEnv({ ...FULL, [ENV.encryptionPassword]: value }),
    ).toThrow(ConfigError);
  });

  it("keeps spaces inside an encryption password as they are", () => {
    expect(
      connectionFromEnv({ ...FULL, [ENV.encryptionPassword]: " two words " }),
    ).toMatchObject({ encryptionPassword: " two words " });
  });
});

describe("forgetEnv", () => {
  it("removes the variables it read, and only those", () => {
    const env: Record<string, string | undefined> = {
      ...FULL,
      [ENV.encryptionPassword]: "pw",
      PATH: "/bin",
    };
    forgetEnv(env);
    expect(env).toEqual({ PATH: "/bin" });
  });
});
