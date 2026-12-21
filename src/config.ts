// The configuration for one person over stdio, from environment
// variables, read once by the entry point and passed down. A plain
// function over a plain record, so a test hands in its own.
//
// A missing or empty variable refuses to start (fail closed). A
// refusal names the variable, never its value; checking that a value
// is well formed (a URL, an API key) is the adapter's, which refuses
// with fixed messages too. Phase 3 documents these for real use.

import type { ActualConnection } from "./actual/index.js";

export const ENV = {
  serverUrl: "ACTUAL_SERVER_URL",
  apiKey: "ACTUAL_API_KEY",
  syncId: "ACTUAL_SYNC_ID",
  encryptionPassword: "ACTUAL_ENCRYPTION_PASSWORD",
} as const;

export class ConfigError extends Error {
  override readonly name = "ConfigError";
}

export function connectionFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): ActualConnection {
  const required = (name: string): string => {
    const value = env[name];
    if (value === undefined || value.trim() === "") {
      throw new ConfigError(`${name} is not set.`);
    }
    return value.trim();
  };
  const serverUrl = required(ENV.serverUrl);
  const key = required(ENV.apiKey);
  const syncId = required(ENV.syncId);
  // Optional, but set and empty is a mistake, not "no encryption".
  const encryptionPassword = env[ENV.encryptionPassword];
  // Only checked, never trimmed: spaces may be part of a password.
  if (encryptionPassword !== undefined && encryptionPassword.trim() === "") {
    throw new ConfigError(
      `${ENV.encryptionPassword} is set but empty or blank; unset it for a budget without end-to-end encryption.`,
    );
  }
  return {
    serverUrl,
    credential: { kind: "api-key", key },
    syncId,
    ...(encryptionPassword === undefined ? {} : { encryptionPassword }),
  };
}

/** Removes the variables from an environment once read, so nothing later reads them. */
export function forgetEnv(env: Record<string, string | undefined>): void {
  for (const name of Object.values(ENV)) delete env[name];
}
