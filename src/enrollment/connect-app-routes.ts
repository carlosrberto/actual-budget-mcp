// "Let this app reach your budgets?": the page an app's request waits at
// (decision 0054). Signing in isn't allowing, and neither is having been
// signed in: it is always shown, and always takes a press. Whoever can't
// allow it as they stand sees why on the first page, and is brought back
// here once they can.

import { AppNotAllowedError, AppUnreadableError } from "../connections/apps.js";
import type { ConnectRequest } from "../connections/authorization-server.js";
import { identityKey } from "../connections/holder.js";
import { BROWSER_COOKIE, cookieOf } from "../cookies.js";
import type { Log } from "../log/index.js";
import { type Links, PATHS, REQUEST_FIELD } from "./links.js";
import {
  type HolderLookup,
  holderIds,
  identityOf,
  type PageApps,
} from "./page-apps.js";
import type { RefusalCode } from "./refusals.js";
import type { Reply, Route, Visit } from "./router.js";
import type { Session, Sessions } from "./sessions.js";
import type { Next, SignInMethod } from "./sign-in.js";
import {
  notToConnect,
  type Standing,
  type StandingDeps,
  standingOf,
} from "./standing.js";
import { askPage } from "./views/connect-app.js";

export interface ConnectAppRoutesDeps extends StandingDeps, HolderLookup {
  readonly links: Links;
  readonly apps: PageApps;
  readonly sessions: Pick<Sessions, "waitFor">;
  readonly signIn: Pick<SignInMethod, "start" | "startAsAnother">;
  readonly log: Log;
}

/** The app whose request waits for this browser; null when none does. */
export async function waitingApp(
  { server }: Pick<PageApps, "server">,
  { request }: Visit,
  id: string,
): Promise<ConnectRequest | RefusalCode> {
  const browser = cookieOf(request.headers, BROWSER_COOKIE);
  try {
    return (await server.requestOf(id, browser)) ?? "request-over";
  } catch (thrown) {
    if (thrown instanceof AppUnreadableError) return "app-unreadable";
    if (thrown instanceof AppNotAllowedError) return "app-not-allowed";
    throw thrown;
  }
}

/**
 * What the page's policy lets its form lead on to: an app's checked return
 * address, by its origin, or by its scheme for one of the app's own. Null for
 * one that a policy has no way to say, or that would say more in it.
 */
export function formSource(address: string): string | null {
  const { protocol, origin } = new URL(address);
  const source =
    protocol === "https:" || protocol === "http:" ? origin : protocol;
  return /^(https?:\/\/[a-z0-9.-]+(:\d+)?|[a-z][a-z0-9+.-]*:)$/.test(source)
    ? source
    : null;
}

export function connectAppRoutes(
  deps: ConnectAppRoutesDeps,
): Map<string, Route> {
  const { links, apps, sessions } = deps;
  const keepsOpener = true;
  const refused = (code: RefusalCode): Reply => ({
    kind: "refused",
    code,
    keepsOpener,
  });

  /** How they stand, if they may let the app in; or the answer to give. */
  const standingToAllow = (session: Session, id: string): Standing | Reply => {
    const standing = standingOf(session.visitor, deps);
    const why = notToConnect(session.visitor, standing);
    if (why === null) return standing;
    if (why !== "see-home") return refused(why);
    sessions.waitFor(session, id);
    return { kind: "go", to: links.home, keepsOpener };
  };
  const isReply = (one: Standing | Reply): one is Reply => !("row" in one);

  const ask = async (visit: Visit): Promise<Reply> => {
    const { request, session } = visit;
    const id = request.query.get(REQUEST_FIELD) ?? "";
    const app = await waitingApp(apps, visit, id);
    if (typeof app === "string") {
      if (session !== null) sessions.waitFor(session, null);
      return refused(app);
    }
    const next: Next = { kind: "connect", id };
    if (session === null) {
      return { kind: "go", to: deps.signIn.start(next), keepsOpener };
    }
    const standing = standingToAllow(session, id);
    if (isReply(standing)) return standing;
    const goesTo = formSource(app.returnAddress);
    return {
      kind: "page",
      keepsOpener,
      ...(goesTo === null ? {} : { formGoesTo: goesTo }),
      page: askPage(links, {
        app,
        label: session.visitor.label,
        formToken: session.formToken,
        budgets: standing.row?.budgets ?? null,
        days: apps.connectionDays,
        useAnother: deps.signIn.startAsAnother(next),
      }),
    };
  };

  const note = (code: "allowed" | "declined", principal: string) =>
    deps.log.write({
      level: "info",
      event: "connect",
      outcome: "ok",
      code,
      principal,
    });

  const answer = async (
    { request, session }: Visit & { readonly session: Session },
    id: string,
    said: string,
  ): Promise<Reply> => {
    const browser = cookieOf(request.headers, BROWSER_COOKIE);
    const { visitor } = session;
    const [holder] = holderIds(visitor, deps);
    if (said !== "allow") {
      const back = await apps.server.refuse(id, browser);
      sessions.waitFor(session, null);
      if (back === null) return refused("request-over");
      note("declined", holder);
      return { kind: "go", to: back, keepsOpener };
    }
    const standing = standingToAllow(session, id);
    if (isReply(standing)) return standing;
    const back = await apps.server.allow(id, browser, {
      id: holder,
      identity: identityKey(identityOf(visitor)),
    });
    sessions.waitFor(session, null);
    if (back === null) return refused("request-over");
    note("allowed", holder);
    return { kind: "go", to: back, keepsOpener };
  };

  return new Map<string, Route>([
    [
      PATHS.connectApp,
      {
        get: { run: ask },
        post: {
          fields: [REQUEST_FIELD, "answer"],
          run: (visit, form) =>
            answer(visit, form[REQUEST_FIELD] ?? "", form.answer ?? ""),
        },
      },
    ],
  ]);
}
