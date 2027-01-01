// A browser to the provider and back (../auth/oidc-sign-in.ts). What it went for
// is sealed in its own cookie and comes back with it, so an answer is good for
// that alone, once, and in that browser. What to do with what the provider says
// is for whoever sent it there.

import type { ProviderConfig } from "../auth/oidc-config.js";
import { createOidcSignIn, type OidcSignIn } from "../auth/oidc-sign-in.js";
import type { ProviderProblem } from "../auth/provider-keys.js";
import {
  clearCookie,
  cookieOf,
  SIGN_IN_COOKIE,
  setCookie,
} from "../cookies.js";
import { createGate } from "../limits.js";
import type { RandomBytes } from "../storage/key-file.js";
import type { ProviderEnrollConfig } from "./config.js";
import { linksOf } from "./links.js";
import { createPendingSeal, PENDING_MS } from "./pending-sign-in.js";
import type { RefusalCode } from "./refusals.js";
import type { Visit } from "./router.js";

/** How many codes are traded at once; each for 5 seconds at most. */
const MAX_TRADES = 8;

export type Claims = Readonly<Record<string, unknown>>;

/** What came back for a goal: what the provider says of them, or why not. */
export type CameBack<Goal> =
  | { readonly goal: Goal; readonly claims: Claims }
  | { readonly goal: Goal; readonly claims: null; readonly code: RefusalCode };

export interface ProviderTrip<Goal> {
  /** Where to send the browser, with the cookie to set; or why it can't go. */
  leave(
    goal: Goal,
    how: Parameters<OidcSignIn["start"]>[0],
  ): Promise<
    { readonly to: string; readonly cookie: string } | ProviderProblem
  >;
  /** Null for an answer to nothing this browser was sent for, or used before. */
  back(visit: Visit): Promise<CameBack<Goal> | null>;
  /** The cookie's end, once it is back. */
  readonly over: string;
}

export function createProviderTrip<Goal>(
  { client, scopes }: Pick<ProviderEnrollConfig, "client" | "scopes">,
  { issuer, publicUrl }: Pick<ProviderConfig, "issuer" | "publicUrl">,
  deps: {
    readonly browserUrl: string | null;
    readonly fetch: typeof globalThis.fetch;
    readonly now: () => Date;
    readonly random: RandomBytes;
  },
): ProviderTrip<Goal> {
  const { redirectUri } = linksOf(publicUrl, deps.browserUrl);
  const signIn = createOidcSignIn(
    { issuer, client, redirectUri, scopes },
    { fetch: deps.fetch, now: deps.now },
  );
  const pending = createPendingSeal<Goal>(deps);
  const trades = createGate(MAX_TRADES);
  return {
    async leave(goal, how) {
      const started = await signIn.start(how);
      if (started.kind === "unavailable") return started.code;
      const sealed = pending.seal(started.pending, goal);
      return {
        to: started.url,
        cookie: setCookie(SIGN_IN_COOKIE, sealed, PENDING_MS),
      };
    },
    async back({ request }) {
      const cookie = cookieOf(request.headers, SIGN_IN_COOKIE);
      const left = cookie === null ? null : pending.take(cookie);
      if (left === null) return null;
      const { next: goal } = left;
      const trade = trades.run(() =>
        signIn.finish(request.query, left.pending),
      );
      if (trade === null) {
        return { goal, claims: null, code: "too-many-sign-ins" };
      }
      const ended = await trade;
      return ended.kind === "signed-in"
        ? { goal, claims: ended.claims }
        : { goal, claims: null, code: ended.code };
    },
    over: clearCookie(SIGN_IN_COOKIE),
  };
}
