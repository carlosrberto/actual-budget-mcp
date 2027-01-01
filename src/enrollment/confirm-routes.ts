// "Confirm it's you": before someone signed in lets anyone in, or does what
// can't be undone, they use their passkey again, unless they did a few minutes
// ago. So a session left open on a desk isn't enough to take an account over.
//
// After it they are back at the page they came from, and press its button
// again (back.ts).

import type { KeptPasskeys } from "../passkeys/kept.js";
import { addressOf, type Back, backFrom, isOfOthers, queryOf } from "./back.js";
import { type Links, PATHS } from "./links.js";
import { ASKING_FIELDS, type Asking } from "./passkey-asking.js";
import type { PasskeyChecks } from "./passkey-checks.js";
import type { RefusalCode } from "./refusals.js";
import type { Reply, Route, SignedInVisit } from "./router.js";
import type { Session, Sessions } from "./sessions.js";
import { confirmPage } from "./views/passkeys.js";

export interface Confirm {
  readonly routes: ReadonlyMap<string, Route>;
  /** What to answer with first; null when they just showed it is them. */
  first(session: Session, back: Back): Reply | null;
}

export function confirmRoutes(deps: {
  readonly links: Links;
  readonly kept: Pick<KeptPasskeys, "accounts">;
  readonly asking: Asking;
  readonly passkeys: PasskeyChecks;
  readonly sessions: Pick<Sessions, "hasProved" | "prove">;
}): Confirm {
  const { links, asking, sessions } = deps;

  const show = async (
    visit: SignedInVisit,
    back: Back,
    problem?: RefusalCode,
  ): Promise<Reply> => {
    const { personId, formToken } = visit.session;
    const { ask, cookie } = await asking.toUse(
      visit,
      { kind: "confirm", personId, back },
      deps.kept.accounts.passkeysOf(personId),
    );
    return {
      kind: "page",
      page: confirmPage(links, {
        ask,
        formToken,
        problem,
        isOfOthers: isOfOthers(back),
        cancel: addressOf(links, back),
      }),
      problem,
      cookies: [cookie],
    };
  };

  return {
    first(session, back) {
      if (sessions.hasProved(session)) return null;
      return { kind: "go", to: `${links.confirm}?${queryOf(back)}` };
    },
    routes: new Map<string, Route>([
      [
        PATHS.confirm,
        {
          get: {
            run({ request, session }) {
              if (session === null) return { kind: "go", to: links.home };
              return show({ request, session }, backFrom(request.query));
            },
          },
          post: {
            fields: ASKING_FIELDS,
            async run(visit, form) {
              const { session } = visit;
              const answered = asking.answered(visit, form, "confirm");
              // Someone else may have signed in to this browser since.
              if (answered?.purpose.personId !== session.personId) {
                return show(visit, { to: "passkeys" }, "sign-in-not-started");
              }
              const { back } = answered.purpose;
              if (answered.answer === null) {
                return show(visit, back, "sign-in-not-started");
              }
              const who = await deps.passkeys.whoIs(answered);
              if (typeof who === "string") return show(visit, back, who);
              if (who.personId !== session.personId) {
                return show(visit, back, "passkey-refused");
              }
              sessions.prove(session);
              return {
                kind: "go",
                to: addressOf(links, back),
                cookies: [asking.over],
              };
            },
          },
        },
      ],
    ]),
  };
}
