// Someone's own passkeys and recovery codes.

import type { Passkey } from "../../passkeys/accounts.js";
import { CODES } from "../../passkeys/codes.js";
import { type Html, html } from "../html.js";
import type { Links } from "../links.js";
import type { Ask } from "../passkey-asking.js";
import type { RefusalCode } from "../refusals.js";
import { form, type Layout, page } from "./layout.js";
import { passkeyForm, problemNote } from "./passkeys.js";

const TITLE = "How you sign in";

export interface HowYouSignIn {
  readonly formToken: string;
  readonly passkeys: readonly Passkey[];
  readonly codesLeft: number;
  readonly now: Date;
}

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

export function howYouSignInPage(
  layout: Layout,
  { formToken, passkeys, codesLeft, now }: HowYouSignIn,
): Html {
  const { links } = layout;
  return page(
    layout,
    "howYouSignIn",
    TITLE,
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
${form(links.newCodes, formToken, html`<button class="quiet">Create new codes</button>`)}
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
    const text = dayOf(new Date(seconds * 1000));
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
    html`<p>Create it in the browser and the device you want to sign in with, or in a password manager that is on both.</p>`,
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
