// Someone's own passkeys and recovery codes.

import type { Passkey } from "../../passkeys/accounts.js";
import { CODES } from "../../passkeys/codes.js";
import { type Html, html } from "../html.js";
import type { Links } from "../links.js";
import type { Ask } from "../passkey-asking.js";
import type { RefusalCode } from "../refusals.js";
import { form, type Layout, onceField, page } from "./layout.js";
import { passkeyForm, problemNote } from "./passkeys.js";
import { dayOf } from "./times.js";

const TITLE = "How you sign in";

export interface HowYouSignIn {
  readonly formToken: string;
  /** For the form that makes new codes. */
  readonly once: string;
  /** They come from creating their passkey, and didn't see their codes. */
  readonly justMade: boolean;
  readonly passkeys: readonly Passkey[];
  readonly codesLeft: number;
  readonly now: Date;
}

export function howYouSignInPage(
  layout: Layout,
  { formToken, once, justMade, passkeys, codesLeft, now }: HowYouSignIn,
): Html {
  const { links } = layout;
  return page(
    layout,
    "howYouSignIn",
    TITLE,
    justMade
      ? html`<p class="note good">Your passkey was created. If you didn't save your recovery codes, create new ones below.</p>`
      : null,
    html`<h2>Passkeys</h2>
<p>You can sign in with any of these. Add another for a device that can't use them.</p>
<ul class="budgets" role="list">
${passkeys.map((one, index) =>
  item(links, formToken, one, {
    id: `passkey-${index + 1}`,
    today: dayOf(now),
    isOnly: passkeys.length === 1,
  }),
)}</ul>
<p class="next"><a class="button" href="${links.addPasskey}">Add a passkey</a></p>
<h2>Recovery codes</h2>
<p>You have ${codesLeft} of ${CODES} codes left. Each lets you create a new passkey, once.</p>
${form(links.newCodes, formToken, html`${onceField(once)}<button class="quiet">Create new codes</button>`)}
<p class="hint">Your current codes will stop working.</p>`,
  );
}

function item(
  links: Links,
  token: string,
  passkey: Passkey,
  at: { readonly id: string; readonly today: string; readonly isOnly: boolean },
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
    at.isOnly
      ? null
      : html`
<details class="remove" name="${at.id}"><summary>Remove</summary>
<p>It stops working here at once. Delete it in your password manager or device too.</p>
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
    "howYouSignIn",
    "Add a passkey",
    html`<p>Do this on the device you want to sign in with. A passkey saved in a password manager works on every device that has it.</p>`,
    problemNote(problem),
    passkeyForm(
      links.addPasskey,
      ask,
      "Create a passkey",
      html`<input type="hidden" name="form_token" value="${formToken}">`,
    ),
    html`<p><a href="${links.howYouSignIn}">Cancel</a></p>`,
  );
}
