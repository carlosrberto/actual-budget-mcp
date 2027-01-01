// The `oauth` mode as far as it goes without a provider: for the smoke tests
// of what is built (test/image/, test/package/, test/archive/). Only this mode
// loads oidc-provider and what it needs, and it does so as it starts, so a
// file of theirs left out of a build is seen nowhere else. Signing in, and the
// tokens, are oauth-dex.test.ts's.

import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { expect } from "vitest";
import { OAUTH_ENV } from "../../src/auth/oauth-mode.js";
import { OIDC_ENV } from "../../src/auth/oidc-mode.js";
import { ENV } from "../../src/config.js";
import { newSigningKey } from "../../src/connections/signing-key.js";
import { ENROLL_ENV } from "../../src/enrollment/variables.js";
import { pageFiles } from "./enrolled.js";
import { freePort, getAs, startHttp } from "./http.js";
import { logLines } from "./mcp.js";

const HOST = "mcp.example.com";

/** The page's settings, which the `oidc` mode can have too. */
export const PAGE_SETTINGS: Readonly<Record<string, string>> = {
  [ENV.httpAllowedHosts]: HOST,
  // Nobody signs in, so it may be one that isn't there: the server starts
  // without it.
  [OIDC_ENV.oidcIssuer]: "https://id.invalid",
  [OIDC_ENV.oidcPublicUrl]: `https://${HOST}/mcp`,
  [ENROLL_ENV.serverUrl]: "https://actual.example.com",
  [ENROLL_ENV.clientId]: "the-page",
  [ENROLL_ENV.allowed]: "budgets",
  [ENROLL_ENV.admins]: "admins",
};

/** Besides those, with the signing key at this path. */
export const ownTokensWith = (signingKeyPath: string) => ({
  [ENV.authMode]: "oauth",
  [OAUTH_ENV.signingKeyFile]: signingKeyPath,
});

/**
 * Asks a server with those settings to connect an app it doesn't know: the
 * library reads the request, and has this server look for the app.
 */
export async function checkOwnTokens(
  origin: string,
  log: () => Promise<string> | string,
): Promise<void> {
  const answer = await getAs(
    origin,
    HOST,
    "/authorize?response_type=code&client_id=made-up",
  );
  expect(answer.status).toBe(400);
  expect(logLines(await log())).toContainEqual(
    expect.objectContaining({ event: "connect", code: "app-unknown" }),
  );
}

/** Starts the server under test in the mode, and asks it that. */
export async function checkStartsWithOwnTokens(): Promise<void> {
  const files = await pageFiles("https://actual.example.com");
  const signingKeyPath = join(dirname(files.keyPath), "signing");
  await writeFile(signingKeyPath, newSigningKey(), { mode: 0o600 });
  const port = await freePort();
  const server = await startHttp({
    ...PAGE_SETTINGS,
    ...files.env,
    ...ownTokensWith(signingKeyPath),
    [ENV.httpPort]: String(port),
  });
  try {
    await checkOwnTokens(`http://127.0.0.1:${port}`, server.stderr);
  } finally {
    await server.stop();
  }
  expect(await server.exited).toBe(0);
}
