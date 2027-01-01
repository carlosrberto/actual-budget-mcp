// Signing in at the provider: a method of the sign-in step (sign-in.ts).

import type { OidcSignIn } from "../auth/oidc-sign-in.js";
import {
  clearCookie,
  cookieOf,
  SIGN_IN_COOKIE,
  setCookie,
} from "../cookies.js";
import type { Gate } from "../limits.js";
import {
  ASK_WHO_FIELD,
  isRequestId,
  type Links,
  PATHS,
  REQUEST_FIELD,
} from "./links.js";
import { PENDING_MS, type PendingSeal } from "./pending-sign-in.js";
import type { Reply, Visit } from "./router.js";
import type { Judged, Visitor } from "./rule.js";
import {
  HOME,
  type Next,
  onTheWay,
  type SignInDone,
  type SignInMethod,
} from "./sign-in.js";
import { signedOutPage } from "./views/pages.js";

export interface ProviderMethodDeps {
  readonly links: Links;
  readonly signIn: OidcSignIn;
  readonly pending: PendingSeal;
  /** How many codes are traded at once. */
  readonly trades: Gate;
  readonly judge: (claims: Readonly<Record<string, unknown>>) => Judged;
  readonly done: SignInDone;
}

type Refused = Extract<Reply, { kind: "refused" }>;

export function providerMethod(deps: ProviderMethodDeps): SignInMethod {
  const { links } = deps;

  const start = async ({ request }: Visit): Promise<Reply> => {
    const id = request.query.get(REQUEST_FIELD) ?? "";
    const next: Next = isRequestId(id) ? { kind: "connect", id } : HOME;
    const started = await deps.signIn.start({
      askWho: request.query.has(ASK_WHO_FIELD),
    });
    if (started.kind === "unavailable") {
      return { kind: "refused", code: started.code, ...onTheWay(next) };
    }
    const sealed = deps.pending.seal(started.pending, next);
    return {
      kind: "go",
      to: started.url,
      cookies: [setCookie(SIGN_IN_COOKIE, sealed, PENDING_MS)],
      ...onTheWay(next),
    };
  };

  /** The code for the claims, the claims for a visitor. */
  const visitorOf = async (
    { request }: Visit,
    pending: Parameters<OidcSignIn["finish"]>[1],
  ): Promise<Visitor | Refused> => {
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
    const over = clearCookie(SIGN_IN_COOKIE);
    const cookie = cookieOf(visit.request.headers, SIGN_IN_COOKIE);
    const left = cookie === null ? null : deps.pending.take(cookie);
    if (left === null) {
      return { kind: "refused", code: "sign-in-not-started", cookies: [over] };
    }
    const { pending, next } = left;
    const visitor = await visitorOf(visit, pending);
    if ("kind" in visitor) {
      return { ...visitor, cookies: [over], ...onTheWay(next) };
    }
    const reply = await deps.done.signedIn(visit, visitor, next);
    return { ...reply, cookies: [...(reply.cookies ?? []), over] };
  };

  const startAt = (next: Next, more: Readonly<Record<string, string>>) => {
    const query = new URLSearchParams({
      ...(next.kind === "home" ? {} : { [REQUEST_FIELD]: next.id }),
      ...more,
    }).toString();
    return query === "" ? links.signIn : `${links.signIn}?${query}`;
  };

  return {
    routes: new Map([
      [PATHS.signIn, { get: { run: start } }],
      [PATHS.callback, { get: { run: finish } }],
    ]),
    firstPage: () => ({
      kind: "page",
      page: signedOutPage({ links, signIn: startAt(HOME, {}) }),
    }),
    start: (next) => startAt(next, {}),
    startAsAnother: (next) => startAt(next, { [ASK_WHO_FIELD]: "1" }),
  };
}
