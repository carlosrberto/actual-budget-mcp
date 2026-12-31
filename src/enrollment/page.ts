// The page where people enroll themselves, put together: what the HTTP
// transport asks for anything under its path.

import type { ClaimPath } from "../auth/claim.js";
import type { OidcSignIn } from "../auth/oidc-sign-in.js";
import type { Log } from "../log/index.js";
import type { BudgetChecks } from "../principals/budget-checks.js";
import type { PeopleList } from "../principals/directory.js";
import type { Pages } from "../transport/pages.js";
import { adminRoutes } from "./admin-routes.js";
import type { RuleConfig } from "./config.js";
import type { Details } from "./details.js";
import { enrollRoutes } from "./enroll-routes.js";
import type { RandomBytes } from "./key-file.js";
import { createCheckLimits, createGate, createQuota } from "./limits.js";
import { linksOf, PAGE_PATH, PATHS } from "./links.js";
import { createPendingSeal } from "./pending-sign-in.js";
import type { People } from "./people.js";
import { createRouter, layoutOf, type Route } from "./router.js";
import { judge } from "./rule.js";
import { createSessions } from "./sessions.js";
import { signInRoutes } from "./sign-in-routes.js";
import { isServed, notToEnroll, pagesFor, standingOf } from "./standing.js";
import { connectPage } from "./views/connect.js";
import { homePage } from "./views/home.js";
import { ICON } from "./views/icon.js";
import { signedOutPage } from "./views/pages.js";
import { SCRIPT } from "./views/script.js";
import { STYLE } from "./views/style.js";

/** How many codes are traded at once; each for 5 seconds at most. */
const MAX_TRADES = 8;
/** How many keys and budgets are checked at once, for everyone. */
const MAX_CHECKS = 4;
/** How many keys a person may have checked, and in how long. */
const MAX_KEYS = 5;
const KEYS_MS = 10 * 60_000;
/** How often what is over is forgotten, though nobody asks for it. */
const PURGE_MS = 60_000;

export interface PageDeps {
  /** This server's address, ending in MCP's path. */
  readonly publicUrl: string;
  /** This server's, for whoever may use it to read. */
  readonly version: string;
  /** Who someone is, as at MCP's path: the `oidc` mode's. */
  readonly identity: { readonly issuer: string; readonly claim: ClaimPath };
  readonly rule: RuleConfig;
  readonly signIn: OidcSignIn;
  readonly people: People;
  /** The people of the principals file, who can't enroll as well. */
  readonly file: Pick<PeopleList, "find">;
  readonly fileIds: readonly string[];
  /** The Actual server of everyone who enrolls. */
  readonly serverUrl: string;
  /** What to type in an AI client, besides this server's address. */
  readonly details: Details;
  readonly checks: Pick<BudgetChecks, "list" | "open">;
  /** Stops what a person has running, and waits for it. */
  readonly drop: (id: string) => Promise<void>;
  /**
   * Stops what a person has running in a budget that went or changed, and
   * waits for it; the others go on.
   */
  readonly refresh: (id: string) => Promise<void>;
  readonly random: RandomBytes;
  readonly now: () => Date;
  readonly log: Log;
}

export interface EnrollmentPage extends Pages {
  /** Ends what runs by itself. */
  stop(): void;
}

export function createPage(deps: PageDeps): EnrollmentPage {
  const { publicUrl, identity, rule, people, log } = deps;
  const { links } = linksOf(publicUrl);
  const site = { links, version: deps.version };
  const sessions = createSessions(deps);
  const routes = new Map<string, Route>([
    [PATHS.script, { get: { run: () => ({ kind: "script", text: SCRIPT }) } }],
    [PATHS.icon, { get: { run: () => ({ kind: "icon", text: ICON }) } }],
    [PATHS.style, { get: { run: () => ({ kind: "style", text: STYLE }) } }],
    [
      PATHS.home,
      {
        get: {
          run: ({ session }) => {
            if (session === null) {
              return { kind: "page", page: signedOutPage({ links }) };
            }
            const { visitor, formToken } = session;
            const standing = standingOf(visitor, deps);
            const layout = layoutOf(site, session, pagesFor(visitor, standing));
            const stranger =
              standing.row === null &&
              !visitor.isAdmin &&
              notToEnroll(visitor, standing) === "not-allowed";
            return {
              kind: "page",
              status: stranger ? 403 : 200,
              page: homePage(layout, {
                standing,
                formToken,
                mayEnroll: notToEnroll(visitor, standing) === null,
                isAllowed: visitor.mayEnroll,
                budgets: sessions.budgetsOf(session),
                serverUrl: deps.serverUrl,
              }),
            };
          },
        },
      },
    ],
    [
      PATHS.connect,
      {
        get: {
          run: ({ session }) => {
            if (session === null) return { kind: "go", to: links.home };
            const standing = standingOf(session.visitor, deps);
            if (!isServed(standing)) return { kind: "go", to: links.home };
            const more = pagesFor(session.visitor, standing);
            const layout = layoutOf(site, session, more);
            const page = connectPage(layout, publicUrl, deps.details);
            return { kind: "page", page };
          },
        },
      },
    ],
    ...signInRoutes({
      links,
      signIn: deps.signIn,
      pending: createPendingSeal(deps),
      trades: createGate(MAX_TRADES),
      judge: (claims) => judge(claims, identity, rule),
      sessions,
      people,
      log,
    }),
    ...enrollRoutes({
      ...deps,
      site,
      sessions,
      limits: createCheckLimits({
        atOnce: MAX_CHECKS,
        keys: createQuota(MAX_KEYS, KEYS_MS, deps.now),
      }),
    }),
    ...adminRoutes({ ...deps, site, sessions }),
  ]);
  const timer = setInterval(sessions.purge, PURGE_MS);
  timer.unref();
  return {
    prefix: PAGE_PATH,
    answer: createRouter({ publicUrl, site, routes, sessions, log }),
    stop: () => clearInterval(timer),
  };
}
