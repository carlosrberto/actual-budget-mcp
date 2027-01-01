// The pages that are the same for everyone.

import type { Html } from "../html.js";
import { html } from "../html.js";
import type { Refusal } from "../refusals.js";
import { document, type Layout, mark, page, SERVER } from "./layout.js";

export const TITLE = "Connect your budget";

/**
 * For whoever isn't signed in: someone new, or back to manage what they have.
 * Which of the two isn't known yet, so it says what suits both. The header is
 * where the script puts the theme switch.
 */
export function signedOutPage({
  links,
  signIn,
}: Pick<Layout, "links"> & {
  /** Where signing in starts. */
  readonly signIn: string;
}): Html {
  return document(
    links,
    { title: `Sign in: ${SERVER}`, looks: "sign-in" },
    html`<header></header>
<main>
${mark(links)}
<h1>${SERVER}</h1>
<p>Sign in to connect a budget, or to manage the ones your AI app can already use.</p>
<p><a class="button" href="${signIn}">Sign in</a></p>
<p class="hint">First time? You'll need an API key from Actual.</p>
</main>`,
  );
}

export function refusalPage(layout: Layout, refusal: Refusal): Html {
  return page(
    layout,
    null,
    refusal.title,
    html`<p class="note problem">${refusal.text}</p>
<p><a href="${layout.links.home}">Back to the start</a></p>`,
  );
}
