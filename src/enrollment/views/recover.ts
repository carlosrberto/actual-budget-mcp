// For someone who can't use their passkey: a code to type, then a new passkey.

import { type Html, html } from "../html.js";
import type { Links } from "../links.js";
import type { Ask } from "../passkey-asking.js";
import type { RefusalCode } from "../refusals.js";
import {
  box,
  passkeyForm,
  problemNote,
  removeOld,
  signedInNote,
} from "./passkeys.js";

/** What to do for an admin with no passkey and no codes. */
const NEW_LINK =
  "https://github.com/carlosrberto/actual-budget-mcp/blob/main/docs/setup/passkeys.md#if-you-cant-sign-in";

export const recoverPage = (
  links: Links,
  { problem }: { readonly problem?: RefusalCode | undefined },
): Html =>
  box(
    links,
    "Use a recovery code",
    html`<p>Enter one of the codes you saved when you created your passkey.</p>`,
    problem === undefined ? null : problemNote(problem),
    html`<form method="post" action="${links.recover}">
<label for="code">Recovery code</label>
<input type="text" id="code" name="code" placeholder="XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="100" required>
<div class="answers"><button>Continue</button><a class="button quiet" href="${links.signIn}">Cancel</a></div>
</form>
<p class="hint">No codes? Ask the server admin to reset your sign-in. If you're the server admin, <a href="${NEW_LINK}">create a new link on the server</a>.</p>`,
  );

export const replacePasskeyPage = (
  links: Links,
  {
    ask,
    problem,
    removesOld,
    codesLeft,
    signedInAs,
  }: {
    readonly ask: Ask;
    readonly problem?: RefusalCode | undefined;
    readonly removesOld: boolean;
    /** Once this one is used. */
    readonly codesLeft: number;
    readonly signedInAs: string | null;
  },
): Html =>
  box(
    links,
    "Create a new passkey",
    html`<p class="note good">Your code works. You'll have ${codesLeft} left after this.</p>`,
    signedInNote(signedInAs),
    problemNote(problem),
    passkeyForm(
      links.replacePasskey,
      ask,
      "Create a passkey",
      removeOld(removesOld),
    ),
  );
