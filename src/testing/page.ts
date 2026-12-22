// The whole page over a fake provider and a real database in a folder of
// the test's own.

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { JWTPayload } from "jose";
import { afterEach } from "vitest";
import type { EnrollConfig } from "../enrollment/config.js";
import { openDatabase } from "../enrollment/database.js";
import { sealingKeysFrom } from "../enrollment/key-file.js";
import { createPeople } from "../enrollment/people.js";
import { createSealer } from "../enrollment/seal.js";
import { type StartPageDeps, startPage } from "../enrollment/start-page.js";
import type { LogEntry } from "../log/index.js";
import { ISSUER, PUBLIC_URL, type SigningKey } from "./oidc-provider.js";
import { pageBrowser } from "./page-browser.js";
import { PAGE_CLIENT, signInProvider } from "./sign-in-provider.js";
import { tempDirs } from "./temp-dir.js";

export const SERVER = "https://actual.example.test";

/** Who may enroll, and who is an admin, in the claims a test signs in with. */
export const ALLOWED = { groups: ["budgets"] };
export const ADMIN = { groups: ["admins"] };

export function pageTests() {
  const newDir = tempDirs("abm-page-");
  const ends: (() => void)[] = [];
  afterEach(() => {
    for (const end of ends.splice(0)) end();
  });

  return function setup(
    key: SigningKey,
    change: Partial<StartPageDeps> = {},
    settings: Partial<EnrollConfig> & { publicUrl?: string } = {},
  ) {
    const { publicUrl = PUBLIC_URL, ...config } = settings;
    const provider = signInProvider(key);
    const sealer = createSealer(
      sealingKeysFrom(Buffer.alloc(32, 1).toString("base64url")),
      randomBytes,
    );
    const database = openDatabase(join(newDir(), "people.sqlite"));
    const people = createPeople({ database, sealer, now: provider.now });
    const logged: LogEntry[] = [];
    const page = startPage(
      {
        databasePath: "",
        sealingKeys: sealingKeysFrom(Buffer.alloc(32, 1).toString("base64url")),
        serverUrl: SERVER,
        client: PAGE_CLIENT,
        scopes: ["openid"],
        rule: {
          claim: ["groups"],
          allowed: ALLOWED.groups,
          admins: ADMIN.groups,
        },
        details: [],
        ...config,
      },
      {
        mode: "oidc",
        issuer: ISSUER,
        publicUrl,
        audiences: ["mcp-client"],
        claim: ["sub"],
        scopes: ["openid"],
      },
      {
        people,
        fetch: provider.fetch,
        now: provider.now,
        random: randomBytes,
        log: { write: (entry) => logged.push(entry) },
        ...change,
      },
    );
    ends.push(() => {
      page.stop();
      database.close();
    });
    const { origin, pathname } = new URL(publicUrl);
    const base = pathname.replace(/\/mcp$/, "");
    /** A new browser, on this machine's side of any proxy. */
    const browser = () => pageBrowser(page.answer, origin);
    const signIn = async (claims: JWTPayload = {}, using = browser()) => {
      const sent = await using.get("/enroll/sign-in");
      const back = provider.approve(sent.location ?? "", claims);
      const answer = await using.get(`/enroll/callback?${back}`);
      return { browser: using, answer };
    };
    return {
      page,
      provider,
      people,
      sealer,
      database,
      logged,
      base,
      browser,
      signIn,
    };
  };
}
