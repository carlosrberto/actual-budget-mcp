// From a link to a passkey, for someone who isn't signed in: the first admin,
// someone invited, someone whose sign-in an admin reset, and an admin who made
// a link with the command (../passkeys/links.ts).
//
// The link's secret is after the `#`, which a browser sends to nobody: the
// script puts it in a form, and takes it off the address and the tab's history.
// The browser may still have the address it opened first in its own files, such
// as its history on disk, which no page can prevent: what ends a link is that it
// works once, and for a while. Opening a link uses
// nothing up, so a program that looks at links before a person does no harm.
// It is used up in the transaction that keeps the passkey, with all that it
// gives.
//
// Whoever this browser was signed in as before is signed out as the new
// session begins (`SignInDone`), and the page says so first.

import { SESSION_COOKIE, setCookie } from "../cookies.js";
import type { Log } from "../log/index.js";
import type { Account } from "../passkeys/accounts.js";
import type { NewCodes } from "../passkeys/codes.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import { isWholeSecret, type Link, type LinkKind } from "../passkeys/links.js";
import type { AccountHolders } from "./account-holders.js";
import { accountNote } from "./account-log.js";
import { allOrNothing, NotKept } from "./all-or-nothing.js";
import { type Links, PASSKEY_MADE, PATHS } from "./links.js";
import {
  type Answered,
  ASKED_FIELD,
  ASKING_FIELDS,
  type Asking,
} from "./passkey-asking.js";
import type { NewPasskey, PasskeyChecks } from "./passkey-checks.js";
import type { People } from "./people.js";
import type { RefusalCode } from "./refusals.js";
import type { Form } from "./request-checks.js";
import type { Reply, Route, Visit } from "./router.js";
import { shownName } from "./rule.js";
import type { SentForms } from "./sent-forms.js";
import type { Sessions } from "./sessions.js";
import { type SignInDone, someoneElse } from "./sign-in.js";
import {
  codesPage,
  createPasskeyPage,
  linkOverPage,
  openingPage,
} from "./views/passkeys.js";

export interface JoinRoutesDeps {
  readonly links: Links;
  readonly kept: KeptPasskeys;
  readonly asking: Asking;
  readonly passkeys: Pick<PasskeyChecks, "made">;
  readonly holders: AccountHolders;
  readonly people: Pick<People, "leave">;
  readonly sessions: Pick<Sessions, "endAllOf">;
  readonly done: SignInDone;
  /** New recovery codes; null while too many others are made. */
  readonly makeCodes: () => Promise<NewCodes | null>;
  readonly sentForms: Pick<SentForms, "wasSent" | "note">;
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

/** A link that is good, and the account it is for if there is one. */
interface Opened {
  readonly link: Link;
  readonly account: Account | null;
}

export function joinRoutes(deps: JoinRoutesDeps): Map<string, Route> {
  const { asking, holders, sentForms } = deps;
  const { accounts, codes, database, links, providerLinks } = deps.kept;
  const note = accountNote(deps.log);

  /** Someone with an account, as they are now; or why they don't get in. */
  const letIn = (personId: string): Account | RefusalCode => {
    const account = accounts.byId(personId);
    // In the file by now: a passkey would be another way in beside it.
    if (account === null || holders.isByFile(account)) return "link-over";
    return holders.isDisabled(personId) ? "person-disabled" : account;
  };

  /** What a link is good for as things stand now; or why it isn't. */
  const opened = (link: Link | null): Opened | RefusalCode => {
    if (link === null) return "link-over";
    if (link.kind === "first-admin" && holders.admins().length > 0) {
      return "link-over";
    }
    if (link.personId === null) return { link, account: null };
    // It stays, for when they are let in again.
    const account = letIn(link.personId);
    return typeof account === "string" ? account : { link, account };
  };

  const refused = (code: RefusalCode): Reply =>
    code === "link-over"
      ? {
          kind: "page",
          status: 403,
          page: linkOverPage(deps.links),
          problem: code,
        }
      : { kind: "refused", code };

  /** The page to create the passkey on; again, it is as they left it. */
  const show = async (
    visit: Visit,
    { link, account }: Opened,
    before?: { readonly problem: RefusalCode; readonly form: Form },
  ): Promise<Reply> => {
    const problem = before?.problem;
    const typed = before?.form.name;
    const name =
      typed === undefined
        ? (account?.name ?? link.name ?? "")
        : shownName(typed);
    const handle = account?.handle ?? accounts.newHandle();
    const { ask, cookie } = await asking.toCreate(
      visit,
      { kind: "create", hash: link.hash, handle },
      // None to leave out: a device they lost may be the one they have again.
      { name, handle, have: [] },
    );
    return {
      kind: "page",
      page: createPasskeyPage(deps.links, {
        ask,
        link,
        name,
        removesOld: before === undefined || before.form.remove !== undefined,
        problem,
        signedInAs: someoneElse(visit, account?.personId),
      }),
      problem,
      cookies: [cookie],
    };
  };

  /** Keeps it all, or nothing; who has the passkey then. */
  const keep = (
    { purpose }: Answered<"create">,
    made: NewPasskey,
    how: {
      readonly name: string;
      readonly removesOld: boolean;
      readonly hashes: NewCodes["hashes"];
    },
  ): { readonly link: Link; readonly account: Account } | RefusalCode =>
    allOrNothing(database, () => {
      const found = opened(links.find(purpose.hash));
      if (typeof found === "string") throw new NotKept(found);
      const { link } = found;
      if (!links.spend(link.hash)) throw new NotKept("link-over");
      const account =
        found.account ??
        accounts.addLocal(
          how.name,
          link.kind === "first-admin",
          purpose.handle,
        );
      const { personId } = account;
      if (link.kind === "reset") {
        // So that an admin can't use the link to read their budgets: neither
        // those there are, nor those they add again by signing in at the
        // provider, to an account that the admin's passkey opens.
        deps.people.leave(personId);
        providerLinks.remove(personId);
        // Their group there says nothing of them any more.
        if (!account.isAdmin) links.cancelMadeBy(personId);
      }
      if (link.kind === "reset" || how.removesOld) {
        accounts.removePasskeys(personId);
      }
      if (!accounts.addPasskey({ ...made, personId })) {
        throw new NotKept("passkey-not-kept");
      }
      codes.replace(personId, how.hashes);
      return { link, account };
    });

  const create = async (visit: Visit, form: Form): Promise<Reply> => {
    const sent = form[ASKED_FIELD] ?? "";
    if (
      visit.session !== null &&
      sentForms.wasSent(sent, visit.session.personId)
    ) {
      // The page with their codes, loaded again: they aren't kept to be shown.
      return { kind: "go", to: `${deps.links.signInOptions}?${PASSKEY_MADE}` };
    }
    const answered = asking.answered(visit, form, "create");
    if (answered === null) {
      return { kind: "refused", code: "passkey-not-asked" };
    }
    const found = opened(links.find(answered.purpose.hash));
    if (typeof found === "string") return refused(found);
    const again = (problem: RefusalCode) =>
      show(visit, found, { problem, form });
    if (answered.answer === null) return again("sign-in-not-started");
    const name = shownName(form.name ?? "");
    if (found.account === null && name === "") return again("name-missing");
    const made = await deps.passkeys.made(visit, answered);
    if (typeof made === "string") return again(made);
    const fresh = await deps.makeCodes();
    if (fresh === null) return again("too-many-sign-ins");
    const result = keep(answered, made, {
      name,
      removesOld: form.remove !== undefined,
      hashes: fresh.hashes,
    });
    if (typeof result === "string") return refused(result);
    const { link } = result;
    const { personId } = result.account;
    sentForms.note(sent, personId);
    note(GAVE[link.kind], { principal: personId, by: link.madeBy });
    if (found.account !== null) {
      // Whoever has a device of theirs is out.
      deps.sessions.endAllOf(personId);
      if (link.kind === "reset") await deps.drop(personId);
    }
    // An admin may have stopped them while what they had running ended.
    const account = letIn(personId);
    if (typeof account === "string") return refused(account);
    const session = await deps.done.begin(visit, holders.visitorOf(account));
    return {
      kind: "page",
      page: codesPage(deps.links, {
        codes: fresh.codes,
        next: deps.links.home,
      }),
      cookies: [setCookie(SESSION_COOKIE, session), asking.over],
    };
  };

  return new Map<string, Route>([
    [
      PATHS.join,
      {
        get: { run: () => ({ kind: "page", page: openingPage(deps.links) }) },
        openPost: {
          fields: ["secret"],
          run(visit, form) {
            const secret = form.secret ?? "";
            // The script took it off the address when it was opened first.
            if (secret === "") return refused("link-missing");
            // A terminal or a message may break it in two, and open the first.
            if (!isWholeSecret(secret)) return refused("link-cut");
            const found = opened(links.open(secret));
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
