// The provider, where people also sign in with a passkey (decision 0055): to
// sign in, to show it is still them, and to link the account they have there.
// Each goes to the provider for that alone. What it went for comes back sealed
// in the browser's cookie (provider-trip.ts), so an answer for one is none for
// another; and the last two are only for the very session that asked.

import { signedInAt } from "../auth/signed-in-at.js";
import type { Log } from "../log/index.js";
import { accountNote } from "./account-log.js";
import { addressOf, type Back, backFrom, queryOf } from "./back.js";
import type { Confirm } from "./confirm-routes.js";
import { ACCOUNTS_LINKED, type Links, PATHS } from "./links.js";
import { PENDING_MS } from "./pending-sign-in.js";
import { personId } from "./people.js";
import type {
  NotLinked,
  ProviderAccounts,
  ProviderPerson,
} from "./provider-accounts.js";
import { startSignIn } from "./provider-method.js";
import type { Claims, ProviderTrip } from "./provider-trip.js";
import type { RefusalCode } from "./refusals.js";
import type { Reply, Route, Visit } from "./router.js";
import { accountLabelOf, type Judged } from "./rule.js";
import {
  isFormTokenOf,
  PROVED_MS,
  type Session,
  type Sessions,
} from "./sessions.js";
import { type Next, onTheWay, type SignInDone } from "./sign-in.js";
import {
  cannotLinkPage,
  linkPage,
  unfinishedPage,
} from "./views/provider-link.js";

/** What a browser goes to the provider for. */
export type Goal =
  | Next
  /** `session`: the form token of who asked, which only that session has. */
  | { readonly kind: "link"; readonly session: string }
  | { readonly kind: "confirm"; readonly session: string; readonly back: Back };

/** What takes someone who is signed in there, to show who they are. */
type ForSession = Extract<Goal, { readonly session: string }>;

export interface ProviderRoutesDeps {
  readonly links: Links;
  readonly trip: ProviderTrip<Goal>;
  readonly judge: (claims: Claims) => Judged;
  readonly accounts: ProviderAccounts;
  readonly confirm: Pick<Confirm, "first">;
  readonly sessions: Pick<Sessions, "isOn" | "prove" | "endAllOf">;
  readonly done: SignInDone;
  /** Stops what a person has running, and waits for it. */
  readonly drop: (id: string) => Promise<void>;
  readonly now: () => Date;
  readonly log: Log;
}

/** An account at the provider that someone may link, until they answer. */
interface Offer {
  readonly they: ProviderPerson;
  readonly at: number;
}

export function providerRoutes(deps: ProviderRoutesDeps): Map<string, Route> {
  const { links, trip, accounts, confirm, sessions } = deps;
  const note = accountNote(deps.log);
  /** In memory, with the session: it goes when that does. */
  const offers = new WeakMap<Session, Offer>();

  const home: Reply = { kind: "go", to: links.home };
  const back: Reply = { kind: "go", to: links.signInOptions };
  const refused = (code: RefusalCode): Reply => ({ kind: "refused", code });

  /** Nothing came of it: says so, and leads back to what it was for. */
  const unfinished = (goal: ForSession, problem: RefusalCode): Reply => ({
    kind: "page",
    page: unfinishedPage(links, {
      problem,
      back:
        goal.kind === "link" ? null : `${links.confirm}?${queryOf(goal.back)}`,
    }),
    problem,
  });

  /** To show that it is them, now: with a sign-in of a few minutes ago. */
  const leave = async (goal: ForSession): Promise<Reply> => {
    const left = await trip.leave(goal, {
      askWho: true,
      maxAgeSeconds: PROVED_MS / 1000,
    });
    return typeof left === "string"
      ? unfinished(goal, left)
      : { kind: "go", to: left.to, cookies: [left.cookie] };
  };

  /** When they signed in, if that was just now. */
  const justSignedIn = (
    claims: Claims,
  ): number | "sign-in-time-missing" | "sign-in-time-old" => {
    const at = signedInAt(claims, deps.now());
    if (at === null) return "sign-in-time-missing";
    return deps.now().getTime() - at < PROVED_MS ? at : "sign-in-time-old";
  };

  const offerOf = (session: Session): ProviderPerson | null => {
    const offer = offers.get(session);
    return offer !== undefined && deps.now().getTime() - offer.at < PENDING_MS
      ? offer.they
      : null;
  };

  const cannotLink = (why: NotLinked, { label }: ProviderPerson): Reply =>
    why === "link-has-budgets" ||
    why === "link-has-apps" ||
    why === "link-in-use"
      ? {
          kind: "page",
          page: cannotLinkPage(links, { why, label }),
          problem: why,
        }
      : refused(why);

  /** What each goal does with what the provider said, once it is known whose. */
  const signedIn = (
    visit: Visit,
    next: Next,
    they: ProviderPerson,
    claims: Claims,
  ): Promise<Reply> | Reply => {
    const visitor = accounts.arrive(they);
    if (typeof visitor === "string") {
      return { ...refused(visitor), ...onTheWay(next) };
    }
    // They may have come back without being asked anything: only what the
    // provider says of when they signed in shows that it is them now.
    const provedAt = signedInAt(claims, deps.now()) ?? 0;
    return deps.done.signedIn(visit, visitor, next, provedAt);
  };

  const confirmed = (
    session: Session,
    goal: Extract<Goal, { kind: "confirm" }>,
    they: ProviderPerson,
    claims: Claims,
  ): Reply => {
    const must = accounts.identityOf(session.visitor, session.personId);
    if (must === null || personId(must) !== personId(they.visitor.who)) {
      return unfinished(goal, "confirm-other-account");
    }
    const at = justSignedIn(claims);
    if (typeof at === "string") return unfinished(goal, at);
    sessions.prove(session, at);
    return { kind: "go", to: addressOf(links, goal.back) };
  };

  const offered = (
    session: Session,
    goal: Extract<Goal, { kind: "link" }>,
    they: ProviderPerson,
    claims: Claims,
  ): Reply => {
    const at = justSignedIn(claims);
    if (typeof at === "string") return unfinished(goal, at);
    const why = accounts.whyNotToLink(session.personId, they);
    if (why !== null) return cannotLink(why, they);
    offers.set(session, { they, at: deps.now().getTime() });
    return { kind: "go", to: links.linkAccount };
  };

  const answerTo = async (visit: Visit): Promise<Reply> => {
    const came = await trip.back(visit);
    if (came === null) return refused("sign-in-not-started");
    const { goal } = came;
    const isToSignIn = goal.kind === "home" || goal.kind === "connect";
    const failed = (code: RefusalCode): Reply =>
      isToSignIn
        ? { ...refused(code), ...onTheWay(goal) }
        : unfinished(goal, code);
    if (came.claims === null) return failed(came.code);
    const judged = deps.judge(came.claims);
    if (judged.kind === "refused") return failed(judged.code);
    const { visitor } = judged;
    const they = { visitor, label: accountLabelOf(came.claims, visitor.who) };
    if (isToSignIn) return signedIn(visit, goal, they, came.claims);
    const { session } = visit;
    // Another person, or the same one anew, may have this browser since.
    if (
      session === null ||
      !isFormTokenOf(session, goal.session) ||
      !sessions.isOn(session)
    ) {
      return refused("sign-in-not-started");
    }
    return goal.kind === "confirm"
      ? confirmed(session, goal, they, came.claims)
      : offered(session, goal, they, came.claims);
  };

  return new Map<string, Route>([
    [PATHS.signInAtProvider, { get: { run: startSignIn(trip) } }],
    [
      PATHS.callback,
      {
        get: {
          async run(visit) {
            const reply = await answerTo(visit);
            return { ...reply, cookies: [...(reply.cookies ?? []), trip.over] };
          },
        },
      },
    ],
    [
      PATHS.confirmAtProvider,
      {
        get: {
          run({ request, session }) {
            if (session === null) return home;
            const { visitor, formToken } = session;
            if (accounts.identityOf(visitor, session.personId) === null) {
              return back;
            }
            return leave({
              kind: "confirm",
              session: formToken,
              back: backFrom(request.query),
            });
          },
        },
      },
    ],
    [
      PATHS.linkAtProvider,
      {
        get: {
          run({ session }) {
            if (session === null) return home;
            const isLinked = accounts.linkOf(session.personId) !== null;
            if (session.visitor.isGuest || isLinked) return back;
            return (
              confirm.first(session, { to: "passkeys" }) ??
              leave({ kind: "link", session: session.formToken })
            );
          },
        },
      },
    ],
    [
      PATHS.linkAccount,
      {
        get: {
          run({ session }) {
            if (session === null) return home;
            const they = offerOf(session);
            if (they === null) return back;
            return {
              kind: "page",
              page: linkPage(links, {
                formToken: session.formToken,
                id: personId(they.visitor.who),
                label: they.label,
                name: session.visitor.label,
              }),
            };
          },
        },
        post: {
          fields: ["id"],
          async run({ session }, form) {
            const they = offerOf(session);
            // It was another one that they saw, or long ago.
            if (they === null || form.id !== personId(they.visitor.who)) {
              return refused("sign-in-not-started");
            }
            const first = confirm.first(session, { to: "link" });
            if (first !== null) return first;
            const linked = accounts.link(session.personId, they);
            offers.delete(session);
            if (typeof linked === "string") return cannotLink(linked, they);
            note("account-linked", { principal: session.personId });
            if (linked.replaced !== null) {
              sessions.endAllOf(linked.replaced);
              await deps.drop(linked.replaced);
            }
            return {
              kind: "go",
              to: `${links.signInOptions}?${ACCOUNTS_LINKED}`,
            };
          },
        },
      },
    ],
  ]);
}
