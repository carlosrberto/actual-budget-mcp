// From a link to a passkey, for someone who isn't signed in: the first admin,
// someone invited, someone whose sign-in an admin reset, and an admin who made
// a link with the command (../passkeys/links.ts).
//
// The link's secret is after the `#`, which a browser sends to nobody: the
// script puts it in a form, and takes it off the address. Opening a link uses
// nothing up, so a program that looks at links before a person does no harm.
// It is used up in the transaction that keeps the passkey, with all that it
// gives.
//
// Whoever this browser was signed in as before is signed out as the new
// session begins (`SignInDone`), and the page says so first.

import { SESSION_COOKIE, setCookie } from "../cookies.js";
import type { Gate } from "../limits.js";
import type { Log } from "../log/index.js";
import type { Account } from "../passkeys/accounts.js";
import { browserName } from "../passkeys/browser-name.js";
import type { NewCodes } from "../passkeys/codes.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import { keptIn } from "../passkeys/kept-in.js";
import type { Link, LinkKind } from "../passkeys/links.js";
import type { Made, Webauthn } from "../passkeys/webauthn.js";
import type { AccountHolders } from "./account-holders.js";
import { type Links, PATHS } from "./links.js";
import { type Answered, ASKING_FIELDS, type Asking } from "./passkey-asking.js";
import type { People } from "./people.js";
import type { RefusalCode } from "./refusals.js";
import type { Form } from "./request-checks.js";
import type { Reply, Route, Visit } from "./router.js";
import { shownName } from "./rule.js";
import type { Sessions } from "./sessions.js";
import type { SignInDone } from "./sign-in.js";
import {
  codesPage,
  createPasskeyPage,
  linkOverPage,
  openingPage,
} from "./views/passkeys.js";

export interface JoinRoutesDeps {
  readonly links: Links;
  readonly kept: KeptPasskeys;
  readonly webauthn: Pick<Webauthn, "made">;
  readonly asking: Asking;
  /** How many answers are checked at once. */
  readonly checks: Gate;
  readonly holders: AccountHolders;
  readonly people: Pick<People, "leave">;
  readonly sessions: Pick<Sessions, "endAllOf">;
  readonly done: SignInDone;
  /** Stops what a person has running, and waits for it. */
  readonly drop: (id: string) => Promise<void>;
  readonly log: Log;
}

/** For the log: what each kind of link gave. */
const GAVE: Readonly<Record<LinkKind, string>> = {
  "first-admin": "first-admin",
  invitation: "joined",
  reset: "sign-in-reset",
  "admin-recovery": "passkey-created",
};

/** Why nothing was kept: thrown to leave the transaction. */
class NotKept extends Error {
  override readonly name = "NotKept";
  constructor(readonly code: RefusalCode) {
    super(code);
  }
}

/** A link that is good, and the account it is for if there is one. */
interface Opened {
  readonly link: Link;
  readonly account: Account | null;
}

export function joinRoutes(deps: JoinRoutesDeps): Map<string, Route> {
  const { links, asking, holders, log } = deps;
  const { accounts, codes, database, links: kept } = deps.kept;

  /** What a link is good for as things stand now; or why it isn't. */
  const opened = (link: Link | null): Opened | RefusalCode => {
    if (link === null) return "link-over";
    if (link.kind === "first-admin" && holders.admins().length > 0) {
      return "link-over";
    }
    if (link.personId === null) return { link, account: null };
    const account = accounts.byId(link.personId);
    if (account === null) return "link-over";
    // It stays, for when they are let in again.
    return holders.isDisabled(account.personId)
      ? "person-disabled"
      : { link, account };
  };

  const refused = (code: RefusalCode): Reply =>
    code === "link-over"
      ? { kind: "page", status: 403, page: linkOverPage(links), problem: code }
      : { kind: "refused", code };

  /** The page to create the passkey on. `typed`: the name, if they did. */
  const show = async (
    visit: Visit,
    { link, account }: Opened,
    problem?: RefusalCode,
    typed?: string,
  ): Promise<Reply> => {
    const name = typed ?? account?.name ?? link.name ?? "";
    const handle = account?.handle ?? accounts.newHandle();
    const { ask, cookie } = await asking.toCreate(
      visit,
      { kind: "create", by: { kind: "link", hash: link.hash }, handle },
      // None to leave out: a device they lost may be the one they have again.
      { name, handle, have: [] },
    );
    const { session } = visit;
    return {
      kind: "page",
      page: createPasskeyPage(links, {
        ask,
        link,
        name,
        problem,
        signedInAs:
          session !== null && session.personId !== account?.personId
            ? session.visitor.label
            : null,
      }),
      problem,
      cookies: [cookie],
    };
  };

  /** Keeps it all, or nothing; who has the passkey then. */
  const keep = (
    { purpose }: Answered<"create">,
    made: Made,
    how: {
      readonly name: string;
      readonly removesOld: boolean;
      readonly passkeyName: string;
      readonly hashes: NewCodes["hashes"];
    },
  ): { readonly link: Link; readonly account: Account } =>
    database.transaction(() => {
      const found = opened(kept.find(purpose.by.hash));
      if (typeof found === "string") throw new NotKept(found);
      const { link } = found;
      if (!kept.spend(link.hash)) throw new NotKept("link-over");
      const account =
        found.account ??
        accounts.addLocal(
          how.name,
          link.kind === "first-admin",
          purpose.handle,
        );
      const { personId } = account;
      if (link.kind === "reset") {
        // So that an admin can't use the link to read their budgets.
        deps.people.leave(personId);
      }
      if (link.kind === "reset" || how.removesOld) {
        accounts.removePasskeys(personId);
      }
      const isKept = accounts.addPasskey({
        ...made,
        personId,
        name: how.passkeyName,
        keptIn: keptIn(made.aaguid),
      });
      if (!isKept) throw new NotKept("passkey-not-kept");
      codes.replace(personId, how.hashes);
      return { link, account };
    });

  const create = async (visit: Visit, form: Form): Promise<Reply> => {
    const answered = asking.answered(visit, form, "create");
    if (answered === null) {
      return { kind: "refused", code: "passkey-not-asked" };
    }
    const found = opened(kept.find(answered.purpose.by.hash));
    if (typeof found === "string") return refused(found);
    const { account } = found;
    const typed = shownName(form.name ?? "");
    const again = (code: RefusalCode) => show(visit, found, code, typed);
    if (account === null && typed === "") return again("name-missing");
    const checked = deps.checks.run(() =>
      deps.webauthn.made(answered.answer, answered.challenge),
    );
    if (checked === null) return again("too-many-sign-ins");
    const made = await checked;
    if (made === null || !asking.use(answered)) {
      return again("passkey-not-made");
    }
    const fresh = await codes.make();
    let kept_: ReturnType<typeof keep>;
    try {
      kept_ = keep(answered, made, {
        name: typed,
        removesOld: form.remove !== undefined,
        passkeyName: browserName(visit.request.headers["user-agent"]?.[0]),
        hashes: fresh.hashes,
      });
    } catch (thrown) {
      if (!(thrown instanceof NotKept)) throw thrown;
      return refused(thrown.code);
    }
    const { personId } = kept_.account;
    log.write({
      level: "info",
      event: "enroll",
      outcome: "ok",
      code: GAVE[kept_.link.kind],
      principal: personId,
      ...(kept_.link.madeBy === null ? {} : { by: kept_.link.madeBy }),
    });
    if (account !== null) {
      // Whoever has a device of theirs is out.
      deps.sessions.endAllOf(personId);
      if (kept_.link.kind === "reset") await deps.drop(personId);
    }
    const session = await deps.done.begin(
      visit,
      holders.visitorOf(kept_.account),
    );
    return {
      kind: "page",
      page: codesPage(links, { codes: fresh.codes, next: links.home }),
      cookies: [setCookie(SESSION_COOKIE, session), asking.over],
    };
  };

  return new Map<string, Route>([
    [
      PATHS.join,
      {
        get: { run: () => ({ kind: "page", page: openingPage(links) }) },
        openPost: {
          fields: ["secret"],
          run(visit, form) {
            const found = opened(kept.open(form.secret ?? ""));
            return typeof found === "string"
              ? refused(found)
              : show(visit, found);
          },
        },
      },
    ],
    [
      PATHS.createPasskey,
      {
        openPost: {
          fields: ASKING_FIELDS,
          optional: ["name", "remove"],
          run: create,
        },
      },
    ],
  ]);
}
