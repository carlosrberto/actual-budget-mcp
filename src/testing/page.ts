// The whole page over a fake provider and a real database in a folder of
// the test's own.

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { JWTPayload } from "jose";
import { afterEach } from "vitest";
import { ActualError } from "../actual/errors.js";
import type { ListedBudget } from "../actual/types.js";
import { openDatabase } from "../enrollment/database.js";
import { sealingKeysFrom } from "../enrollment/key-file.js";
import { createPeople } from "../enrollment/people.js";
import { createSealer } from "../enrollment/seal.js";
import {
  type PageSettings,
  type StartPageDeps,
  startPage,
} from "../enrollment/start-page.js";
import type { LogEntry } from "../log/index.js";
import type { BudgetChecks, BudgetToTry } from "../principals/budget-checks.js";
import { fakeList } from "./fake-people.js";
import { ISSUER, PUBLIC_URL, type SigningKey } from "./oidc-provider.js";
import { pageBrowser } from "./page-browser.js";
import { PAGE_CLIENT, signInProvider } from "./sign-in-provider.js";
import { tempDirs } from "./temp-dir.js";

export const SERVER = "https://actual.example.test";

/** Who may enroll, and who is an admin, in the claims a test signs in with. */
export const ALLOWED = { groups: ["budgets"] };
export const ADMIN = { groups: ["admins"] };

export const HOME: ListedBudget = {
  syncId: "sync-home",
  name: "Home",
  encrypted: false,
};
export const VAULT: ListedBudget = {
  syncId: "sync-vault",
  name: "Vault",
  encrypted: true,
};
export const VAULT_PASSWORD = "vault password";
export const SHOP: ListedBudget = {
  syncId: "sync-shop",
  name: "Shop",
  encrypted: false,
};

/** Actual, as far as the page asks it: what each key opens. */
export interface FakeChecks extends Pick<BudgetChecks, "list" | "open"> {
  readonly keys: Map<string, readonly ListedBudget[]>;
  readonly listed: string[];
  readonly opened: BudgetToTry[];
  /** Every check waits for this, when set. */
  gate: Promise<void> | undefined;
  /** Every check fails with this, when set. */
  failure: Error | undefined;
}

function fakeChecks(): FakeChecks {
  const checks: FakeChecks = {
    keys: new Map([
      ["key-home", [HOME]],
      ["key-both", [HOME, VAULT]],
      ["key-shop", [SHOP]],
      ["key-all", [HOME, SHOP, VAULT]],
      ["key-none", []],
    ]),
    listed: [],
    opened: [],
    gate: undefined,
    failure: undefined,
    async list(apiKey) {
      checks.listed.push(apiKey);
      await checks.gate;
      if (checks.failure !== undefined) throw checks.failure;
      const budgets = checks.keys.get(apiKey);
      if (budgets === undefined) throw new ActualError("auth-failed");
      return budgets;
    },
    async open(budget) {
      checks.opened.push(budget);
      await checks.gate;
      if (checks.failure !== undefined) throw checks.failure;
      if (
        budget.syncId === VAULT.syncId &&
        budget.encryptionPassword !== VAULT_PASSWORD
      ) {
        throw new ActualError("encryption-failed");
      }
    },
  };
  return checks;
}

/** This server's, as the page says it. */
export const VERSION = "1.2.3";

export function pageTests() {
  const newDir = tempDirs("abm-page-");
  const ends: (() => void)[] = [];
  afterEach(() => {
    for (const end of ends.splice(0)) end();
  });

  return function setup(
    key: SigningKey,
    change: Partial<StartPageDeps> = {},
    settings: Partial<PageSettings> & { publicUrl?: string } = {},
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
    const file = fakeList();
    const dropped: string[] = [];
    const refreshed: string[] = [];
    const checks = fakeChecks();
    const page = startPage(
      {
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
        version: VERSION,
        people,
        file,
        fileIds: ["user-in-file"],
        checks,
        drop: async (id) => {
          dropped.push(id);
        },
        refresh: async (id) => {
          refreshed.push(id);
        },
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
    const { origin } = new URL(publicUrl);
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
      file,
      dropped,
      refreshed,
      checks,
      browser,
      signIn,
    };
  };
}
