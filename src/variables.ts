// The names of the environment variables every part of the configuration
// may speak of, and how one is described. An auth mode's own are with the
// mode (src/auth/); config.ts puts them all in one list.

export type Env = Readonly<Record<string, string | undefined>>;

export const ENV = {
  serverUrl: "ACTUAL_SERVER_URL",
  apiKey: "ACTUAL_API_KEY",
  syncId: "ACTUAL_SYNC_ID",
  encryptionPassword: "ACTUAL_ENCRYPTION_PASSWORD",
  writes: "ACTUAL_WRITES",
  principalsFile: "ACTUAL_PRINCIPALS_FILE",
  principal: "ACTUAL_PRINCIPAL",
  startTimeout: "ACTUAL_START_TIMEOUT_SECONDS",
  readTimeout: "ACTUAL_READ_TIMEOUT_SECONDS",
  httpPort: "ACTUAL_HTTP_PORT",
  authMode: "ACTUAL_AUTH_MODE",
  httpAddress: "ACTUAL_HTTP_ADDRESS",
  httpAllowedHosts: "ACTUAL_HTTP_ALLOWED_HOSTS",
  httpAllowedOrigins: "ACTUAL_HTTP_ALLOWED_ORIGINS",
} as const;

/** A setting that must not start; says which and why, never its value. */
export class ConfigError extends Error {
  override readonly name = "ConfigError";
}
