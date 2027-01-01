// Signing in with a passkey: a method of the sign-in step (sign-in.ts). The
// page asks for whichever passkey of this server's the person picks, so nobody
// types who they are, and an answer that isn't good says nothing of who is
// here: whatever is wrong with it, the page says the same.

import type { AccountHolders } from "./account-holders.js";
import { type Links, PATHS } from "./links.js";
import { ASKING_FIELDS, type Asking } from "./passkey-asking.js";
import type { PasskeyChecks } from "./passkey-checks.js";
import type { RefusalCode } from "./refusals.js";
import type { Reply, Visit } from "./router.js";
import {
  HOME,
  type Next,
  nextIn,
  onTheWay,
  type SignInAddress,
  type SignInDone,
  type SignInMethod,
} from "./sign-in.js";
import { signInPage } from "./views/passkeys.js";

export interface PasskeyMethodDeps {
  readonly links: Links;
  readonly asking: Asking;
  readonly passkeys: PasskeyChecks;
  readonly holders: Pick<AccountHolders, "visitorOf">;
  readonly done: SignInDone;
  /** Where to sign in at the provider instead; null where there is none. */
  readonly providerSignIn: SignInAddress | null;
}

export function passkeyMethod(deps: PasskeyMethodDeps): SignInMethod {
  const { links, asking } = deps;

  /** The page to sign in on, and what went wrong before, if it did. */
  const show = async (
    visit: Visit,
    next: Next,
    problem?: RefusalCode,
  ): Promise<Reply> => {
    const { ask, cookie } = await asking.toUse(visit, {
      kind: "sign-in",
      next,
    });
    // Someone signed in already is here to use another account.
    const how = visit.session === null ? "start" : "startAsAnother";
    const providerAddress = deps.providerSignIn?.[how](next) ?? null;
    return {
      kind: "page",
      page: signInPage(links, { ask, problem, providerAddress }),
      problem,
      cookies: [cookie],
      ...onTheWay(next),
    };
  };

  return {
    routes: new Map([
      [
        PATHS.signIn,
        {
          get: {
            // It asks for a passkey whoever is signed in, so there is nothing
            // more to do for someone who wants to use another account.
            run: (visit: Visit) => show(visit, nextIn(visit)),
          },
          openPost: {
            fields: ASKING_FIELDS,
            async run(visit, form) {
              const answered = asking.answered(visit, form, "sign-in");
              if (answered === null) {
                return show(visit, HOME, "sign-in-not-started");
              }
              const { next } = answered.purpose;
              if (answered.answer === null) {
                return show(visit, next, "sign-in-not-started");
              }
              const who = await deps.passkeys.whoIs(answered);
              if (typeof who === "string") return show(visit, next, who);
              const reply = await deps.done.signedIn(
                visit,
                deps.holders.visitorOf(who),
                next,
              );
              return {
                ...reply,
                cookies: [...(reply.cookies ?? []), asking.over],
              };
            },
          },
        },
      ],
    ]),
    firstPage: (visit) => show(visit, HOME),
  };
}
