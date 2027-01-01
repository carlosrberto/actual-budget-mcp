// Someone's own passkeys and recovery codes, and the account they have at the
// provider where they can sign in there too.

import type { Passkey } from "../../passkeys/accounts.js";
import { CODES } from "../../passkeys/codes.js";
import { type Html, html } from "../html.js";
import type { Links } from "../links.js";
import type { Ask } from "../passkey-asking.js";
import type { RefusalCode } from "../refusals.js";
import { form, type Layout, onceField, page } from "./layout.js";
import { passkeyForm, problemNote } from "./passkeys.js";
import { dayOf } from "./times.js";

const TITLE = "Sign-in options";

export interface SignInOptions {
  readonly formToken: string;
  /** For the form that makes new codes. */
  readonly once: string;
  /**
   * What they come from: creating their passkey, whose codes they didn't see,
   * or linking an account.
   */
  readonly justDone: "passkey" | "link" | null;
  readonly passkeys: readonly Passkey[];
  /**
   * The account they have at the provider, as it calls them, or none that is
   * linked; null where people sign in at no provider.
   */
  readonly provider: { readonly label: string | null } | null;
  readonly codesLeft: number;
  readonly now: Date;
}

const DONE = {
  passkey:
    "Your passkey was created. If you didn't save your recovery codes, create new ones below.",
  link: "Your accounts are linked. You can now sign in either way.",
} as const;

export function signInOptionsPage(
  layout: Layout,
  {
    formToken,
    once,
    justDone,
    passkeys,
    provider,
    codesLeft,
    now,
  }: SignInOptions,
): Html {
  const { links } = layout;
  const isLinked = provider !== null && provider.label !== null;
  return page(
    layout,
    "signInOptions",
    TITLE,
    justDone === null ? null : html`<p class="note good">${DONE[justDone]}</p>`,
    passkeys.length === 0
      ? html`<h2>Passkeys</h2>
<p>You have none yet. With one, you can also sign in with your fingerprint, your face or your PIN, and you keep the same budgets and apps.</p>`
      : html`<h2>Passkeys</h2>
<p>You can sign in with any of these. Add another for a device that can't use them.</p>
<ul class="budgets" role="list">
${passkeys.map((one, index) =>
  item(links, formToken, one, {
    id: `passkey-${index + 1}`,
    today: dayOf(now),
    isOnly: passkeys.length === 1,
    isLinked,
  }),
)}</ul>`,
    html`
<p class="next"><a class="button" href="${links.addPasskey}">Add a passkey</a></p>
`,
    provider === null
      ? null
      : providerSection(links, formToken, provider.label, passkeys.length > 0),
    passkeys.length === 0
      ? null
      : html`<h2>Recovery codes</h2>
<p>You have ${codesLeft} of ${CODES} codes left. Each lets you create a new passkey, once.</p>
${form(links.newCodes, formToken, html`${onceField(once)}<button class="quiet">Create new codes</button>`)}
<p class="hint">Your current codes will stop working.</p>`,
  );
}

function providerSection(
  links: Links,
  token: string,
  label: string | null,
  hasPasskey: boolean,
): Html {
  if (label === null) {
    return html`<h2>Sign-in service</h2>
<p>If you also have an account there, link it to sign in either way. You keep the same budgets and apps.</p>
<p><a class="button quiet" href="${links.linkAtProvider}">Link my account</a></p>
`;
  }
  return hasPasskey
    ? html`<h2>Sign-in service</h2>
<p>Linked to <strong>${label}</strong>. You can sign in with it too.</p>
${form(links.unlinkAccount, token, html`<button class="quiet">Unlink it</button>`)}
`
    : html`<h2>Sign-in service</h2>
<p>Linked to <strong>${label}</strong>.</p>
<p class="hint">You can unlink it once you have a passkey.</p>
`;
}

/** For someone who signs in at the provider and has no account here. */
export function noAccountPage(
  layout: Layout,
  { isInFile }: { readonly isInFile: boolean },
): Html {
  const ask = isInFile
    ? layout.signedIn?.isAdmin === true
      ? null
      : html`<p>To change it, ask the server admin.</p>`
    : html`<p>Ask the server admin to let you in.</p>`;
  return page(
    layout,
    "signInOptions",
    TITLE,
    html`<p>You sign in with the sign-in service. ${
      isInFile
        ? "Your access is set in the server's configuration file"
        : "You have no account on this server"
    }, so you can't add a passkey here.</p>`,
    ask,
  );
}

function item(
  links: Links,
  token: string,
  passkey: Passkey,
  at: {
    readonly id: string;
    readonly today: string;
    readonly isOnly: boolean;
    /** Whether they could still sign in, at the provider, without it. */
    readonly isLinked: boolean;
  },
): Html {
  const { id, name, keptIn, createdAt, usedAt } = passkey;
  const day = (seconds: number) => {
    const text = dayOf(seconds);
    return text === at.today ? "today" : text;
  };
  const hidden = html`<input type="hidden" name="id" value="${id}">`;
  return html`<li class="budget" aria-labelledby="${at.id}"><div class="title"><h2 id="${at.id}">${name}</h2></div>
<p class="hint">${keptIn === null ? null : `${keptIn}. `}Added ${day(createdAt)}${
    usedAt === null ? null : `, last used ${day(usedAt)}`
  }.</p>
<div class="choices">
<details name="${at.id}"><summary>Rename</summary>
${form(
  links.renamePasskey,
  token,
  html`${hidden}
<label for="${at.id}-name">New name</label>
<input id="${at.id}-name" name="name" type="text" required maxlength="100" autocomplete="off" spellcheck="false" value="${name}">
<button>Save the name</button>`,
)}
</details>${
    at.isOnly && !at.isLinked
      ? null
      : html`
<details class="remove" name="${at.id}"><summary>Remove</summary>
<p>It stops working here at once. Delete it in your password manager or device too.</p>${
          at.isOnly
            ? html`
<p>It's your only passkey: your recovery codes are deleted with it, and you'll sign in only with the sign-in service.</p>`
            : null
        }
${form(
  links.removePasskey,
  token,
  html`${hidden}
<button class="danger">Remove this passkey</button>`,
)}
</details>`
  }
</div></li>
`;
}

export function addPasskeyPage(
  layout: Layout,
  {
    ask,
    formToken,
    problem,
  }: {
    readonly ask: Ask;
    readonly formToken: string;
    readonly problem?: RefusalCode | undefined;
  },
): Html {
  const { links } = layout;
  return page(
    layout,
    "signInOptions",
    "Add a passkey",
    html`<p>Do this on the device you want to sign in with. A passkey saved in a password manager works on every device that has it.</p>`,
    problemNote(problem),
    passkeyForm(
      links.addPasskey,
      ask,
      "Create a passkey",
      html`<input type="hidden" name="form_token" value="${formToken}">`,
    ),
    html`<p><a href="${links.signInOptions}">Cancel</a></p>`,
  );
}
