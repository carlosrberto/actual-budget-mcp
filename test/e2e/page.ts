// The built server with the page on, and people who use it from a browser:
// what the suites of both providers share (page-*.test.ts). The server is
// `localhost` and the provider `127.0.0.1`, so they are two sites, as they
// are for anyone's browser.

import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { OIDC_ENV } from "../../src/auth/oidc-mode.js";
import { ENV } from "../../src/config.js";
import { ENROLL_ENV } from "../../src/enrollment/variables.js";
import type { Cleanup } from "../harness/cleanup.js";
import { type HoldProxy, startHoldProxy } from "../harness/hold-proxy.js";
import {
  idOf,
  type OidcProvider,
  PAGE_CLIENT_ID,
  type PersonName,
} from "../harness/oidc-providers.js";
import { Browser } from "./browser.js";
import { type PageFiles, pageFiles } from "./enrolled.js";
import { context } from "./helpers.js";
import { freePort, type HttpServer, startHttp } from "./http.js";

export interface PageServer {
  readonly server: HttpServer;
  readonly provider: OidcProvider;
  /** In front of Actual, for the server alone. */
  readonly proxy: HoldProxy;
  readonly files: PageFiles;
  /** What the server was started with, to start it again. */
  readonly env: Record<string, string>;
  /** The address people give their client. */
  readonly publicUrl: string;
  /** Where the page is. */
  readonly pageUrl: string;
}

export interface PageAddresses {
  readonly publicUrl: string;
  /** Where the provider sends a browser back to. */
  readonly callback: string;
}

/** A principals file with the admin alone, whose budget is user D's. */
async function fileWithAdmin(dir: string, serverUrl: string): Promise<string> {
  const { userD } = context();
  await writeFile(join(dir, "admin-key"), userD.apiKey, { mode: 0o600 });
  const path = join(dir, "principals.json");
  const entry = {
    id: "admin-d",
    oidcIdentity: idOf("admin-d"),
    serverUrl,
    syncId: userD.syncId,
    apiKeyFile: "admin-key",
  };
  await writeFile(path, JSON.stringify({ principals: [entry] }));
  return path;
}

/** Starts both; `settings` are what differs with the provider. */
export async function startPageServer(
  cleanup: Cleanup,
  startProvider: (at: PageAddresses) => Promise<OidcProvider>,
  settings: (at: PageAddresses) => Record<string, string>,
  details?: unknown,
): Promise<PageServer> {
  const port = await freePort();
  const origin = `http://localhost:${port}`;
  const pageUrl = `${origin}/enroll`;
  const at = { publicUrl: `${origin}/mcp`, callback: `${pageUrl}/callback` };
  const provider = await cleanup.add(startProvider(at));
  const proxy = await startHoldProxy(context().serverUrl);
  await cleanup.add(Promise.resolve({ stop: () => proxy.close() }));
  const files = await pageFiles(proxy.url);
  const env: Record<string, string> = {
    [ENV.httpPort]: String(port),
    [ENV.authMode]: "oidc",
    [OIDC_ENV.oidcIssuer]: provider.issuer,
    [OIDC_ENV.oidcPublicUrl]: at.publicUrl,
    [ENROLL_ENV.clientId]: PAGE_CLIENT_ID,
    ...files.env,
    [ENV.principalsFile]: await fileWithAdmin(
      dirname(files.keyPath),
      proxy.url,
    ),
    ...settings(at),
  };
  if (details !== undefined) {
    const path = join(dirname(files.keyPath), "details.json");
    await writeFile(path, JSON.stringify(details));
    env[ENROLL_ENV.detailsFile] = path;
  }
  const server = await cleanup.add(startHttp(env));
  return {
    server,
    provider,
    proxy,
    files,
    env,
    publicUrl: at.publicUrl,
    pageUrl,
  };
}

/** A new browser where someone has signed in to the page. */
export async function signedIn(
  { pageUrl, provider }: Pick<PageServer, "pageUrl" | "provider">,
  name: PersonName,
  browser = new Browser(),
): Promise<Browser> {
  await browser.open(pageUrl);
  await browser.follow("Sign in");
  // Someone the provider remembers isn't asked again.
  if (browser.page.url.origin !== new URL(pageUrl).origin) {
    await browser.submit(provider.form(name));
  }
  return browser;
}
