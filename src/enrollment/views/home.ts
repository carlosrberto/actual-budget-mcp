// What someone signed in sees: how they stand, and the forms for it.

import type { ListedBudget } from "../../actual/types.js";
import type { Detail } from "../details.js";
import { type Html, html } from "../html.js";
import type { Links } from "../links.js";
import type { InFile, Standing } from "../standing.js";
import { form, type Layout, page } from "./layout.js";
import { TITLE } from "./pages.js";
import { type Step, steps } from "./steps.js";

export interface Home {
  readonly standing: Standing;
  readonly formToken: string;
  /** Whether they may give a key now. */
  readonly mayEnroll: boolean;
  /** Whether the server's rule lets them enroll, were nothing else against it. */
  readonly isAllowed: boolean;
  /** What the key they just pasted opens, when one is waiting. */
  readonly budgets: readonly ListedBudget[] | null;
  /** This server's, for their AI client. */
  readonly address: string;
  readonly details: readonly Detail[];
}

export function homePage(layout: Layout, home: Home): Html {
  const { links } = layout;
  const { standing, mayEnroll, isAllowed, budgets, formToken } = home;
  const isAdmin = layout.signedIn?.isAdmin === true;
  const step = stepOf(home);
  return page(
    layout,
    TITLE,
    step === null ? null : steps(step),
    how(standing, mayEnroll, isAdmin && isAllowed),
    mayEnroll && budgets !== null ? pick(links, formToken, budgets) : null,
    isServed(standing) ? connect(home) : null,
    mayEnroll ? keyForm(links, formToken, standing, budgets !== null) : null,
    standing.row === null ? null : leave(links, formToken, standing),
  );
}

/**
 * None for whoever the steps aren't for: the file's people, or the refused.
 * Someone enrolled stays connected while they pick a budget for another key:
 * the one they have serves them until then.
 */
function stepOf({ standing, mayEnroll, budgets }: Home): Step | null {
  if (standing.kind === "enrolled") return "connected";
  if (!mayEnroll) return null;
  return budgets === null ? "key" : "budget";
}

const isServed = (standing: Standing) =>
  standing.kind === "enrolled" ||
  (standing.kind === "in-file" &&
    standing.file === "person" &&
    standing.row === null);

const problem = (text: string) => html`<p class="note problem">${text}</p>`;

/** What is wrong when the file has no one person for them. */
const FILE_PROBLEMS: Readonly<Record<Exclude<InFile, "person">, string>> = {
  several:
    "The server's configuration lists you more than once, so this server refuses you. Ask the server admin to list you only once.",
  refused:
    "The server's configuration lists you, but this server refuses you. Ask the server admin for help.",
  unavailable:
    "This server can't tell right now whether its configuration gives you access. Try again in a while; if it keeps happening, ask the server admin for help.",
};

/** `canMove`: whether they could leave the file and enroll by themselves. */
function how(standing: Standing, mayEnroll: boolean, canMove: boolean): Html {
  switch (standing.kind) {
    case "in-file":
      if (standing.file !== "person") {
        return problem(FILE_PROBLEMS[standing.file]);
      }
      return standing.row === null
        ? html`<p class="note good">You're already connected. Your key and budget are set in
the server's configuration, not on this page, so there's nothing to do here. To
change them, ask the server admin.${
            canMove
              ? html` To manage your access here instead, ask the server admin to take you
out of the server's configuration, then enroll.`
              : null
          }</p>`
        : problem(
            "You have access twice, so this server refuses you: once in the server's configuration, and once because you enrolled here. Remove your key below, or ask the server admin to take you out of the configuration.",
          );
    case "not-enrolled":
      return mayEnroll
        ? html`<p>You aren't connected yet. It takes a key from Actual, and a budget.</p>`
        : problem(
            "You can't enroll here with the account you signed in with. Ask the server admin to let you in, or sign out and sign in as someone else.",
          );
    case "disabled":
      return problem(
        "An admin of this server stopped your access. Ask an admin to start it again.",
      );
    case "server-changed":
      return problem(
        "This server now uses an Actual server at a different address, so your key no longer works here. Paste a key from that server below.",
      );
    case "enrolled": {
      const { stored, writes, createdAt } = standing.row;
      return html`<p class="note good">You are connected${
        mayEnroll
          ? null
          : ", though you couldn't enroll again with the account you signed in with"
      }.</p>
<dl>
<dt>Budget</dt><dd>Sync ID <code>${stored?.syncId ?? ""}</code></dd>
<dt>What your AI client can do</dt><dd>${
        writes
          ? "Read this budget, and change it with the write tools."
          : "Read this budget. Write tools are off; only an admin of this server can turn them on."
      }</dd>
<dt>Since</dt><dd>${createdAt.slice(0, 10)}</dd>
</dl>`;
    }
  }
}

// Both secrets are typed as a new password: a browser ignores `off` for one,
// and would fill in what it keeps for this site.

function keyForm(
  links: Links,
  token: string,
  { kind }: Standing,
  waiting: boolean,
): Html {
  const again = kind === "enrolled";
  return html`<h2>${
    waiting
      ? "Another key"
      : again
        ? "Another key or budget"
        : "Your Actual key"
  }</h2>
<p>In Actual, signed in as yourself, open Settings, General, Security, API keys.
Make a key and choose only the budget you want your AI client to read.${
    again
      ? " The new key replaces the one here; delete the old one in Actual afterwards."
      : null
  }</p>
${form(
  links.key,
  token,
  html`<label for="api_key">API key</label>
<input id="api_key" name="api_key" type="password" required autocomplete="new-password" spellcheck="false" placeholder="actual_…">
<button${waiting || again ? html` class="quiet"` : null}>Check the key</button>`,
)}`;
}

function pick(
  links: Links,
  token: string,
  budgets: readonly ListedBudget[],
): Html {
  const encrypted = budgets.some((budget) => budget.encrypted);
  return html`<h2>Pick your budget</h2>
${form(
  links.budget,
  token,
  html`<fieldset>
<legend>Budgets this key opens</legend>
${budgets.map(
  (
    budget,
  ) => html`<label class="choice"><input type="radio" name="sync_id" value="${budget.syncId}" required${
    budgets.length === 1 ? html` checked` : null
  }> ${budget.name === "" ? "(no name)" : budget.name}${budget.encrypted ? " (encrypted)" : null}</label>
`,
)}</fieldset>
${
  encrypted
    ? html`<label for="encryption_password">Encryption password, for an encrypted budget</label>
<input id="encryption_password" name="encryption_password" type="password" autocomplete="new-password">`
    : html`<input type="hidden" name="encryption_password" value="">`
}
<button>Use this budget</button>`,
)}
<p>This server opens the budget once to check that it works, which can take a
moment. Then it keeps your key and password encrypted, and uses them only for you.</p>`;
}

function connect({ address, details }: Home): Html {
  return html`<h2>Connect your AI client</h2>
<p>Add this server to it as a remote MCP server, then sign in as you did here.</p>
<dl class="copy">
<dt>Address</dt><dd><code>${address}</code></dd>
${details.map(
  ({ label, value, secret }) => html`<dt>${label}</dt><dd>${
    secret
      ? html`<details><summary>Show</summary><code>${value}</code></details>`
      : html`<code>${value}</code>`
  }</dd>
`,
)}</dl>`;
}

function leave(links: Links, token: string, standing: Standing): Html | null {
  if (standing.kind === "disabled" && standing.row.stored === null) return null;
  return html`<h2>Remove your key</h2>
<p>This server forgets your key and your AI client stops working at once. Delete
the key in Actual too.${
    standing.kind === "disabled"
      ? " You will still need an admin to enroll again."
      : null
  }</p>
<details><summary>I want to remove it</summary>
${form(links.remove, token, html`<button class="danger">Remove my key</button>`)}
</details>`;
}
