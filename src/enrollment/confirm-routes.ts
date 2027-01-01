// "Confirm it's you": before someone signed in changes who can sign in, they
// use their passkey again, unless they did a few minutes ago. So a session left
// open on a desk isn't enough to take an account over.
//
// After it they are back at the page they came from, and press its button
// again. That page is a name from a list here, never an address.

import type { KeptPasskeys } from "../passkeys/kept.js";
import { type Links, PATHS } from "./links.js";
import { ASKING_FIELDS, type Asking } from "./passkey-asking.js";
import type { PasskeyChecks } from "./passkey-checks.js";
import type { RefusalCode } from "./refusals.js";
import type { Reply, Route, SignedInVisit } from "./router.js";
import type { Session, Sessions } from "./sessions.js";
import { confirmPage } from "./views/passkeys.js";

const PLACES = {
  passkeys: "howYouSignIn",
  add: "addPasskey",
  role: "role",
  reset: "reset",
} as const satisfies Record<string, keyof Links>;

type Place = keyof typeof PLACES;

/** Where to go back to: a page, and the person it is about if it is of one. */
export interface Back {
  readonly to: Place;
  readonly id?: string | undefined;
}

const isPersonId = (text: string) => /^u-[0-9a-f]{16}$/.test(text);

const addressOf = (links: Links, { to, id }: Back): string =>
  id === undefined ? links[PLACES[to]] : `${links[PLACES[to]]}?id=${id}`;

function backFrom(query: URLSearchParams): Back {
  const to = query.get("to") ?? "";
  const id = query.get("id") ?? "";
  return {
    to: Object.hasOwn(PLACES, to) ? (to as Place) : "passkeys",
    ...(isPersonId(id) ? { id } : {}),
  };
}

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
        isOfOthers: back.to === "role" || back.to === "reset",
        cancel: addressOf(links, back),
      }),
      problem,
      cookies: [cookie],
    };
  };

  return {
    first(session, back) {
      if (sessions.hasProved(session)) return null;
      const query = new URLSearchParams({
        to: back.to,
        ...(back.id === undefined ? {} : { id: back.id }),
      });
      return { kind: "go", to: `${links.confirm}?${query}` };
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
