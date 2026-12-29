// Where someone is on the way to being connected, drawn as a row of steps.
// Which step that is, the view that shows it says.

import { type Html, html } from "../html.js";

const STEPS = [
  { id: "sign-in", text: "Sign in" },
  { id: "key", text: "API key" },
  { id: "budget", text: "Budget" },
  { id: "connected", text: "Connected" },
] as const;

/** Whoever is connected is shown their budgets instead of the steps. */
export type Step = Exclude<(typeof STEPS)[number]["id"], "connected">;

/**
 * The steps before `now` are done. The
 * mark that says so is only drawn, so it is said in words too; which step is
 * now, `aria-current` says. Safari takes a list without markers for no list,
 * hence the role.
 */
export function steps(now: Step): Html {
  const at = STEPS.findIndex(({ id }) => id === now);
  const isDone = (index: number) => index < at;
  return html`<ol class="steps" role="list">
${STEPS.map(
  ({ text }, index) =>
    html`<li${isDone(index) ? html` class="done"` : null}${
      index === at ? html` aria-current="step"` : null
    }>${text}${
      isDone(index) ? html`<span class="visually-hidden">, done</span>` : null
    }</li>\n`,
)}</ol>`;
}
