// The step between "who is this browser?" and what asks it: the page, or an
// app that someone is connecting (decision 0054). A method knows how someone
// proves who they are, and nothing of apps. What it has to say it says to
// `signedIn`, the one place that begins a session. Where they were going, it
// carries with the rest of what it remembers, and never as an address.

import type { Connections } from "../connections/connections.js";
import { clearCookie, SESSION_COOKIE, setCookie } from "../cookies.js";
import type { Log } from "../log/index.js";
import {
  ASK_WHO_FIELD,
  askAt,
  isRequestId,
  type Links,
  PATHS,
  REQUEST_FIELD,
} from "./links.js";
import type { People, Who } from "./people.js";
import type { Reply, Route, Visit } from "./router.js";
import type { Visitor } from "./rule.js";
import type { Sessions } from "./sessions.js";

/** Where someone goes on to. Never an address, which could be anyone's. */
export type Next =
  | { readonly kind: "home" }
  /** A request of an app that waits, by its id. */
  | { readonly kind: "connect"; readonly id: string };

export const HOME: Next = { kind: "home" };

export interface SignInMethod {
  /** Its own pages, by the path this server sees. */
  readonly routes: ReadonlyMap<string, Route>;
  /** What the page's own address shows whoever isn't signed in. */
  firstPage(visit: Visit): Promise<Reply> | Reply;
}

/** Where to send a browser that has to sign in, whatever it does there. */
export interface SignInAddress {
  start(next: Next): string;
  /** The same, for someone signed in who wants to use another account. */
  startAsAnother(next: Next): string;
}

export function signInAddress({
  signIn,
}: Pick<Links, "signIn">): SignInAddress {
  const startAt = (next: Next, more: Readonly<Record<string, string>>) => {
    const query = new URLSearchParams({
      ...(next.kind === "home" ? {} : { [REQUEST_FIELD]: next.id }),
      ...more,
    }).toString();
    return query === "" ? signIn : `${signIn}?${query}`;
  };
  return {
    start: (next) => startAt(next, {}),
    startAsAnother: (next) => startAt(next, { [ASK_WHO_FIELD]: "1" }),
  };
}

/** Where such an address says they were going. */
export function nextIn({ request }: Visit): Next {
  const id = request.query.get(REQUEST_FIELD) ?? "";
  return isRequestId(id) ? { kind: "connect", id } : HOME;
}

/** The only way a method ends well. */
export interface SignInDone {
  /**
   * Signs them in, and out whoever this browser was before; the session
   * cookie's value. `provedAt`: see `Sessions.begin`.
   */
  begin(visit: Visit, visitor: Visitor, provedAt?: number): Promise<string>;
  /** The same, and sends them on to where they were going. */
  signedIn(
    visit: Visit,
    visitor: Visitor,
    next: Next,
    provedAt?: number,
  ): Promise<Reply>;
}

/** The one place that says which person an identity is. */
export interface PersonLookup {
  personOf(who: Who): string;
}

/** Whether an answer is on the way to an app: see `Reply.keepsOpener`. */
export const onTheWay = (next: Next): { readonly keepsOpener?: true } =>
  next.kind === "connect" ? { keepsOpener: true } : {};

/** Who this browser is signed in as, for a page that would sign them out. */
export const someoneElse = (
  { session }: Visit,
  personId: string | undefined,
): string | null =>
  session !== null && session.personId !== personId
    ? session.visitor.label
    : null;

export function createSignInDone(deps: {
  readonly links: Links;
  readonly lookup: PersonLookup;
  readonly sessions: Pick<Sessions, "begin" | "end">;
  readonly people: Pick<People, "byId" | "relabel">;
  /** The apps people connected; null in a mode that has none. */
  readonly connections: Pick<Connections, "endAllOf"> | null;
  /**
   * Stops what a person has running, and waits for it; what they allowed an
   * app and it hasn't come for is over, too.
   */
  readonly drop: (id: string) => Promise<void>;
  readonly log: Log;
}): SignInDone {
  const { links, sessions, people, log } = deps;
  const done = (code: string, principal: string) =>
    log.write({
      level: "info",
      event: "enroll",
      outcome: "ok",
      code,
      principal,
    });

  /**
   * Someone who enrolled, and whom the server's rule no longer lets in: no
   * provider says so at a renewal, so here is where it shows.
   */
  const endApps = async (id: string) => {
    if (deps.connections === null) return;
    if (deps.connections.endAllOf(id) > 0) done("apps-ended-not-allowed", id);
    // Without any, too: one they allowed may be about to begin.
    await deps.drop(id);
  };

  const begin: SignInDone["begin"] = async (visit, visitor, provedAt) => {
    const id = deps.lookup.personOf(visitor.who);
    // First, as these may throw: nobody is then signed in, or out.
    const row = people.byId(id);
    if (row !== null && row.label !== visitor.label) {
      people.relabel(id, visitor.label);
    }
    if (!visitor.mayEnroll && !visitor.isOfBefore) await endApps(id);
    // Whoever this browser was before.
    if (visit.session !== null) sessions.end(visit.session);
    const cookie = sessions.begin(visitor, provedAt);
    done("signed-in", id);
    return cookie;
  };

  return {
    begin,
    async signedIn(visit, visitor, next, provedAt) {
      const cookie = await begin(visit, visitor, provedAt);
      return {
        kind: "go",
        to: next.kind === "home" ? links.home : askAt(links, next.id),
        cookies: [setCookie(SESSION_COOKIE, cookie)],
        ...onTheWay(next),
      };
    },
  };
}

export const signOutRoutes = (deps: {
  readonly links: Links;
  readonly sessions: Pick<Sessions, "end">;
}): Map<string, Route> =>
  new Map([
    [
      PATHS.signOut,
      {
        post: {
          fields: [],
          run({ session }) {
            deps.sessions.end(session);
            return {
              kind: "go",
              to: deps.links.home,
              cookies: [clearCookie(SESSION_COOKIE)],
            };
          },
        },
      },
    ],
  ]);
