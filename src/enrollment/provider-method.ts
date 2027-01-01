// Signing in at the provider: a method of the sign-in step (sign-in.ts).

import { ASK_WHO_FIELD, type Links, PATHS } from "./links.js";
import type { Claims, ProviderTrip } from "./provider-trip.js";
import type { Reply, Visit } from "./router.js";
import type { Judged } from "./rule.js";
import {
  HOME,
  type Next,
  nextIn,
  onTheWay,
  type SignInDone,
  type SignInMethod,
  signInAddress,
} from "./sign-in.js";
import { signedOutPage } from "./views/pages.js";

export interface ProviderMethodDeps {
  readonly links: Links;
  readonly trip: ProviderTrip<Next>;
  readonly judge: (claims: Claims) => Judged;
  readonly done: SignInDone;
}

/** Sends a browser to the provider, to come back signed in. */
export const startSignIn =
  (trip: Pick<ProviderTrip<Next>, "leave">) =>
  async (visit: Visit): Promise<Reply> => {
    const next = nextIn(visit);
    const left = await trip.leave(next, {
      askWho: visit.request.query.has(ASK_WHO_FIELD),
    });
    return typeof left === "string"
      ? { kind: "refused", code: left, ...onTheWay(next) }
      : {
          kind: "go",
          to: left.to,
          cookies: [left.cookie],
          ...onTheWay(next),
        };
  };

export function providerMethod(deps: ProviderMethodDeps): SignInMethod {
  const { links, trip } = deps;

  const finish = async (visit: Visit): Promise<Reply> => {
    const cookies = [trip.over];
    const back = await trip.back(visit);
    if (back === null) {
      return { kind: "refused", code: "sign-in-not-started", cookies };
    }
    const next = back.goal;
    if (back.claims === null) {
      const { code } = back;
      return { kind: "refused", code, cookies, ...onTheWay(next) };
    }
    const judged = deps.judge(back.claims);
    if (judged.kind === "refused") {
      return { ...judged, cookies, ...onTheWay(next) };
    }
    const reply = await deps.done.signedIn(visit, judged.visitor, next);
    return { ...reply, cookies: [...(reply.cookies ?? []), ...cookies] };
  };

  return {
    routes: new Map([
      [PATHS.signIn, { get: { run: startSignIn(trip) } }],
      [PATHS.callback, { get: { run: finish } }],
    ]),
    firstPage: () => ({
      kind: "page",
      page: signedOutPage({ links, signIn: signInAddress(links).start(HOME) }),
    }),
  };
}
