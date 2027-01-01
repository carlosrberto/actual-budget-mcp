// The page where people enroll themselves, put together: what the HTTP
// transport asks for anything under its path.

import { createQuota } from "../limits.js";
import type { Log } from "../log/index.js";
import type { BudgetChecks } from "../principals/budget-checks.js";
import type { PeopleList } from "../principals/directory.js";
import type { RandomBytes } from "../storage/key-file.js";
import type { Pages } from "../transport/pages.js";
import { adminRoutes } from "./admin-routes.js";
import { appsRoutes } from "./apps-routes.js";
import { createCheckLimits } from "./check-limits.js";
import { connectAppRoutes, waitingApp } from "./connect-app-routes.js";
import type { Details } from "./details.js";
import { enrollRoutes } from "./enroll-routes.js";
import { askAt, type Links, linksOf, PAGE_PATH, PATHS } from "./links.js";
import type { PageApps } from "./page-apps.js";
import { type People, personId } from "./people.js";
import {
  createRouter,
  layoutOf,
  type Route,
  type SignedInVisit,
} from "./router.js";
import type { Visitor } from "./rule.js";
import { createSessions, type Sessions } from "./sessions.js";
import {
  createSignInDone,
  type PersonLookup,
  type SignInDone,
  type SignInMethod,
  signOutRoutes,
} from "./sign-in.js";
import { isServed, notToEnroll, pagesFor, standingOf } from "./standing.js";
import { connectPage } from "./views/connect.js";
import { homePage, type Onward } from "./views/home.js";
import { ICON } from "./views/icon.js";
import type { Site } from "./views/layout.js";
import { SCRIPT } from "./views/script.js";
import { STYLE } from "./views/style.js";

/** How many keys and budgets are checked at once, for everyone. */
const MAX_CHECKS = 4;
/** How many keys a person may have checked, and in how long. */
const MAX_KEYS = 5;
const KEYS_MS = 10 * 60_000;
/** How often what is over is forgotten, though nobody asks for it. */
const PURGE_MS = 60_000;

/** What the page has for whatever signs people in. */
export interface PageKit {
  readonly links: Links;
  readonly site: Site;
  readonly sessions: Sessions;
  readonly done: SignInDone;
  /** Stops what a person has running, and waits for it. */
  readonly drop: (id: string) => Promise<void>;
}

/** How people sign in, and the pages that come with it. */
export interface WaysIn {
  readonly signIn: SignInMethod;
  readonly routes?: ReadonlyMap<string, Route>;
  /** In place of the admin's view of who enrolled. */
  readonly users?: ReadonlyMap<string, Route>;
}

export interface PageDeps {
  /** This server's address, ending in MCP's path. */
  readonly publicUrl: string;
  /** An address of the browser's own; null when it is the public one. */
  readonly browserUrl: string | null;
  /** The apps, in the mode where they get this server's tokens; or null. */
  readonly apps: PageApps | null;
  /** This server's, for whoever may use it to read. */
  readonly version: string;
  readonly waysIn: (kit: PageKit) => WaysIn;
  /** Whether people sign in to this server itself. */
  readonly hasAccounts?: boolean;
  /** See `createSessions`. */
  readonly asNow?: (visitor: Visitor, personId: string) => Visitor | null;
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

export function createPage(given: PageDeps): EnrollmentPage {
  const deps: PageDeps = {
    ...given,
    // Whoever is stopped loses what they allowed and no app has come for too.
    drop(id) {
      given.apps?.server.forget(id);
      return given.drop(id);
    },
  };
  const { publicUrl, people, apps, log } = deps;
  const { links, page } = linksOf(publicUrl, deps.browserUrl);
  const site: Site = {
    links,
    version: deps.version,
    hasApps: apps !== null,
    hasAccounts: deps.hasAccounts,
  };
  const lookup: PersonLookup = { personOf: personId };
  const sessions = createSessions({ ...deps, ...lookup });
  const {
    signIn,
    routes: more = new Map<string, Route>(),
    users,
  } = deps.waysIn({
    links,
    site,
    sessions,
    drop: deps.drop,
    done: createSignInDone({
      links,
      lookup,
      sessions,
      people,
      connections: apps?.connections ?? null,
      drop: deps.drop,
      log,
    }),
  });

  /** What the app is called that someone goes on to, if it still waits. */
  const goesOnTo = async (visit: SignedInVisit): Promise<Onward | null> => {
    const id = sessions.waitingFor(visit.session);
    if (apps === null || id === null) return null;
    const app = await waitingApp(apps, visit, id);
    if (typeof app !== "string") {
      return { name: app.appName, link: askAt(links, id) };
    }
    sessions.waitFor(visit.session, null);
    return null;
  };

  const routes = new Map<string, Route>([
    [PATHS.script, { get: { run: () => ({ kind: "script", text: SCRIPT }) } }],
    [PATHS.icon, { get: { run: () => ({ kind: "icon", text: ICON }) } }],
    [PATHS.style, { get: { run: () => ({ kind: "style", text: STYLE }) } }],
    [
      PATHS.home,
      {
        onTheWay: true,
        get: {
          run: async ({ request, session }) => {
            if (session === null) {
              return signIn.firstPage({ request, session });
            }
            const onward = await goesOnTo({ request, session });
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
                budgets: sessions.budgetsOf(session),
                serverUrl: deps.serverUrl,
                onward,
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
            const page = connectPage(layout, publicUrl, {
              details: deps.details,
              added: apps?.rows.allAdded() ?? [],
            });
            return { kind: "page", page };
          },
        },
      },
    ],
    ...signIn.routes,
    ...more,
    ...signOutRoutes({ links, sessions }),
    ...(apps === null
      ? []
      : [
          ...connectAppRoutes({
            ...deps,
            links,
            apps,
            lookup,
            sessions,
            signIn,
          }),
          ...appsRoutes({ ...deps, site, apps, lookup }),
        ]),
    ...enrollRoutes({
      ...deps,
      site,
      sessions,
      limits: createCheckLimits({
        atOnce: MAX_CHECKS,
        keys: createQuota(MAX_KEYS, KEYS_MS, deps.now),
      }),
    }),
    ...(users ?? adminRoutes({ ...deps, site, sessions })),
  ]);
  const timer = setInterval(sessions.purge, PURGE_MS);
  timer.unref();
  return {
    prefix: PAGE_PATH,
    answer: createRouter({
      page,
      publicHost: new URL(publicUrl).host,
      site,
      routes,
      sessions,
      log,
    }),
    stop: () => clearInterval(timer),
  };
}
