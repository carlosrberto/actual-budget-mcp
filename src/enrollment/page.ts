// The page where people enroll themselves, put together: what the HTTP
// transport asks for anything under its path.

import type { ClaimPath } from "../auth/claim.js";
import type { OidcSignIn } from "../auth/oidc-sign-in.js";
import type { Log } from "../log/index.js";
import type { Pages } from "../transport/pages.js";
import type { RuleConfig } from "./config.js";
import type { RandomBytes } from "./key-file.js";
import { createGate } from "./limits.js";
import { linksOf, PAGE_PATH, PATHS } from "./links.js";
import { createPendingSeal } from "./pending-sign-in.js";
import type { People } from "./people.js";
import { createRouter, layoutOf, type Route } from "./router.js";
import { judge } from "./rule.js";
import { createSessions } from "./sessions.js";
import { signInRoutes } from "./sign-in-routes.js";
import { signedInPage, signedOutPage } from "./views/pages.js";
import { STYLE } from "./views/style.js";

/** How many codes are traded at once; each for 5 seconds at most. */
const MAX_TRADES = 8;
/** How often what is over is forgotten, though nobody asks for it. */
const PURGE_MS = 60_000;

export interface PageDeps {
  /** This server's address, ending in MCP's path. */
  readonly publicUrl: string;
  /** Who someone is, as at MCP's path: the `oidc` mode's. */
  readonly identity: { readonly issuer: string; readonly claim: ClaimPath };
  readonly rule: RuleConfig;
  readonly signIn: OidcSignIn;
  readonly people: People;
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
  const sessions = createSessions(deps);
  const routes = new Map<string, Route>([
    [PATHS.style, { get: { run: () => ({ kind: "style", text: STYLE }) } }],
    [
      PATHS.home,
      {
        get: {
          run: ({ session }) => {
            const view = session === null ? signedOutPage : signedInPage;
            return { kind: "page", page: view(layoutOf(links, session)) };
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
  ]);
  const timer = setInterval(sessions.purge, PURGE_MS);
  timer.unref();
  return {
    prefix: PAGE_PATH,
    answer: createRouter({ publicUrl, links, routes, sessions, log }),
    stop: () => clearInterval(timer),
  };
}
