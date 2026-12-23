// Where someone is on the way to being connected, drawn as a row of steps.
// Which step that is, the view that shows it says.

import { type Html, html } from "../html.js";

const STEPS = [
  { id: "sign-in", text: "Sign in" },
  { id: "key", text: "API key" },
  { id: "budget", text: "Budget" },
  { id: "connected", text: "Connected" },
] as const;

export type Step = (typeof STEPS)[number]["id"];

/** The steps before `now` are done; the last is done once it is reached. */
export function steps(now: Step): Html {
  const at = STEPS.findIndex(({ id }) => id === now);
  const isDone = (index: number) => index < at || now === "connected";
  return html`<ol class="steps">
${STEPS.map(
  ({ text }, index) =>
    html`<li${isDone(index) ? html` class="done"` : null}${
      index === at ? html` aria-current="step"` : null
    }>${text}</li>\n`,
)}</ol>`;
}
