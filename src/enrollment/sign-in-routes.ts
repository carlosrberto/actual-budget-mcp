// Signing in to the page, and out of it.

import type { OidcSignIn } from "../auth/oidc-sign-in.js";
import type { Log } from "../log/index.js";
import {
  clearCookie,
  cookieOf,
  SESSION_COOKIE,
  SIGN_IN_COOKIE,
  setCookie,
} from "./cookies.js";
import type { Gate } from "./limits.js";
import type { Links } from "./links.js";
import { PATHS } from "./links.js";
import { PENDING_MS, type PendingSeal } from "./pending-sign-in.js";
import { type People, personId } from "./people.js";
import type { Reply, Route, Visit } from "./router.js";
import type { Judged, Visitor } from "./rule.js";
import type { Sessions } from "./sessions.js";

export interface SignInRoutesDeps {
  readonly links: Links;
  readonly signIn: OidcSignIn;
  readonly pending: PendingSeal;
  /** How many codes are traded at once. */
  readonly trades: Gate;
  readonly judge: (claims: Readonly<Record<string, unknown>>) => Judged;
  readonly sessions: Sessions;
  readonly people: Pick<People, "byId" | "relabel">;
  readonly log: Log;
}

export function signInRoutes(deps: SignInRoutesDeps): Map<string, Route> {
  const { links, sessions, log } = deps;

  const start = async (): Promise<Reply> => {
    const started = await deps.signIn.start();
    if (started.kind === "unavailable") {
      return { kind: "refused", code: started.code };
    }
    const sealed = deps.pending.seal(started.pending);
    return {
      kind: "go",
      to: started.url,
      cookies: [setCookie(SIGN_IN_COOKIE, sealed, PENDING_MS)],
    };
  };

  /** The code for the claims, the claims for a visitor. */
  const visitorOf = async ({
    request,
  }: Visit): Promise<Visitor | Extract<Reply, { kind: "refused" }>> => {
    const cookie = cookieOf(request.headers, SIGN_IN_COOKIE);
    const pending = cookie === null ? null : deps.pending.take(cookie);
    if (pending === null) {
      return { kind: "refused", code: "sign-in-not-started" };
    }
    const trade = deps.trades.run(() =>
      deps.signIn.finish(request.query, pending),
    );
    if (trade === null) return { kind: "refused", code: "too-many-sign-ins" };
    const signedIn = await trade;
    if (signedIn.kind !== "signed-in") {
      return { kind: "refused", code: signedIn.code };
    }
    const judged = deps.judge(signedIn.claims);
    return judged.kind === "refused" ? judged : judged.visitor;
  };

  const finish = async (visit: Visit): Promise<Reply> => {
    const visitor = await visitorOf(visit);
    const over = clearCookie(SIGN_IN_COOKIE);
    if ("kind" in visitor) return { ...visitor, cookies: [over] };
    const id = personId(visitor.who);
    // First, as it may throw: nobody is then signed in, or out.
    const row = deps.people.byId(id);
    if (row !== null && row.label !== visitor.label) {
      deps.people.relabel(id, visitor.label);
    }
    // Whoever this browser was before.
    if (visit.session !== null) sessions.end(visit.session);
    const cookie = sessions.begin(visitor);
    log.write({
      level: "info",
      event: "enroll",
      outcome: "ok",
      code: "signed-in",
      principal: id,
    });
    return {
      kind: "go",
      to: links.home,
      cookies: [setCookie(SESSION_COOKIE, cookie), over],
    };
  };

  return new Map<string, Route>([
    [PATHS.signIn, { get: { run: start } }],
    [PATHS.callback, { get: { run: finish } }],
    [
      PATHS.signOut,
      {
        post: {
          fields: [],
          run({ session }) {
            sessions.end(session);
            return {
              kind: "go",
              to: links.home,
              cookies: [clearCookie(SESSION_COOKIE)],
            };
          },
        },
      },
    ],
  ]);
}
