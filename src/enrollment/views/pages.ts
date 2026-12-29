// The pages that are the same for everyone.

import type { Html } from "../html.js";
import { html } from "../html.js";
import type { Refusal } from "../refusals.js";
import { type Layout, page } from "./layout.js";
import { steps } from "./steps.js";

export const TITLE = "Connect your budget";

export function signedOutPage(layout: Layout): Html {
  return page(
    layout,
    null,
    TITLE,
    steps("sign-in"),
    html`<p>Here you give this server access to your Actual budget, so your AI app
can answer questions from it. Sign in, paste an API key you made in Actual,
and pick the budget.</p>
<p><a class="button" href="${layout.links.signIn}">Sign in</a></p>`,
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
