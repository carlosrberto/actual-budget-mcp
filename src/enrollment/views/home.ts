// What someone signed in sees: how they stand, and the forms for it.

import type { ListedBudget } from "../../actual/types.js";
import { budgetId } from "../../principals/budget-names.js";
import type { Details } from "../details.js";
import { type Html, html } from "../html.js";
import type { Links } from "../links.js";
import {
  budgetOf,
  type EnrolledBudget,
  type EnrolledPerson,
  replacedBy,
} from "../people.js";
import type { InFile, Standing } from "../standing.js";
import { connect } from "./connect.js";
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
  readonly details: Details;
  /** The Actual server keys are given for now. */
  readonly serverUrl: string;
}

/**
 * What the one budget someone has is called once they add another, unless
 * they type a name for it: shown in the form, so they see it (decision 0042).
 */
export const FIRST_NAME = "First budget";

export function homePage(layout: Layout, home: Home): Html {
  const { links } = layout;
  const { standing, mayEnroll, isAllowed, budgets, formToken } = home;
  const isAdmin = layout.signedIn?.isAdmin === true;
  const step = stepOf(home);
  const { row } = standing;
  const hasBudgets =
    (standing.kind === "enrolled" || standing.kind === "server-changed") &&
    row !== null &&
    row.budgets.length > 0;
  return page(
    layout,
    TITLE,
    step === null ? null : steps(step),
    how(standing, mayEnroll, isAdmin && isAllowed, home.serverUrl),
    hasBudgets ? yours(links, formToken, row, home.serverUrl) : null,
    mayEnroll && budgets !== null
      ? pick(links, formToken, budgets, hasBudgets ? row : null, home.serverUrl)
      : null,
    isServed(standing) ? connect(home.address, home.details) : null,
    mayEnroll ? keyForm(links, formToken, standing, budgets !== null) : null,
    row === null ? null : leave(links, formToken, standing),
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

/**
 * `canMove`: whether they could leave the file and enroll by themselves.
 * `serverUrl`: the Actual server keys are given for now.
 */
function how(
  standing: Standing,
  mayEnroll: boolean,
  canMove: boolean,
  serverUrl: string,
): Html {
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
      return moved(standing.row, serverUrl);
    case "enrolled":
      return html`<p class="note good">You are connected${
        mayEnroll
          ? null
          : ", though you couldn't enroll again with the account you signed in with"
      }.</p>`;
  }
}

/**
 * What someone refused for a key at another Actual server must do: with one
 * budget, pick theirs at the server now, which takes its place; with
 * several, each named, give it a key from there or remove it.
 */
function moved(person: EnrolledPerson | null, serverUrl: string): Html {
  const away = (person?.budgets ?? []).filter(
    (budget) => budget.serverUrl !== serverUrl,
  );
  if ((person?.budgets.length ?? 0) <= 1) {
    return problem(
      "This server now uses an Actual server at a different address, so your key no longer works here. Paste a key from that server below and pick your budget there: it takes the place of the one you have.",
    );
  }
  const names = away.map(
    (budget, index) =>
      html`${index === 0 ? null : ", "}<strong>${budget.name ?? "No name yet"}</strong>`,
  );
  return html`<p class="note problem">This server now uses an Actual server at a different address,
and the key of ${away.length === 1 ? "this budget" : "these budgets"} is for the one before: ${names}.
Your AI client is refused until ${away.length === 1 ? "it is" : "each is"} given a key from the server now,
below, or removed.</p>`;
}

/** Their budgets, and what they can do to each. */
function yours(
  links: Links,
  token: string,
  person: EnrolledPerson,
  serverUrl: string,
): Html {
  const count = person.budgets.length;
  const several = count > 1;
  return html`<h2>${several ? "Your budgets" : "Your budget"}</h2>
${
  several
    ? html`<p>Your AI client says which budget each question is about, by these names.</p>`
    : null
}<ul class="budgets" role="list">
${person.budgets.map(
  (budget, index) =>
    html`${budgetItem(links, token, budget, index, count, serverUrl)}\n`,
)}</ul>`;
}

function budgetItem(
  links: Links,
  token: string,
  budget: EnrolledBudget,
  index: number,
  count: number,
  serverUrl: string,
): Html {
  const several = count > 1;
  const { syncId, name, writes, createdAt } = budget;
  const id = `budget-${index + 1}`;
  const hidden = html`<input type="hidden" name="sync_id" value="${syncId}">`;
  return html`<li class="budget" aria-labelledby="${id}">
<h3 id="${id}">${name ?? "No name yet"}</h3>
${
  budget.serverUrl === serverUrl
    ? null
    : html`<p class="note problem">${
        several
          ? "Its key is for an Actual server this server no longer uses. Give it a key from the server now below, or remove it."
          : "Its key is for an Actual server this server no longer uses. Paste a key from the server now below, and pick the budget there: it takes this one's place."
      }</p>\n`
}<dl>
<dt>Sync ID</dt><dd><code>${syncId}</code></dd>
<dt>What your AI client can do</dt><dd>${
    writes
      ? "Read this budget, and change it with the write tools."
      : "Read this budget. Write tools are off; only an admin of this server can turn them on."
  }</dd>
<dt>Its id, for an admin of this server</dt><dd><code>${budgetId(syncId)}</code></dd>
<dt>Since</dt><dd>${createdAt.slice(0, 10)}</dd>
</dl>
<details><summary>Rename</summary>
${form(
  links.rename,
  token,
  html`${hidden}
<label for="${id}-name">New name</label>
<input id="${id}-name" name="name" type="text" required autocomplete="off" spellcheck="false" value="${name ?? ""}">
<button class="quiet">Rename</button>`,
)}
</details>${
    several
      ? html`
<details><summary>Remove</summary>
<p>Your AI client stops reaching this budget at once; the others stay. Delete its
key in Actual too.${
          count === 2
            ? " With one budget left, your AI client names none again: a chat that is already open may need to start again."
            : null
        }</p>
${form(
  links.removeBudget,
  token,
  html`${hidden}
<button class="danger">Remove this budget</button>`,
)}
</details>`
      : null
  }
</li>`;
}

// Both secrets are typed as a new password: a browser ignores `off` for one,
// and would fill in what it keeps for this site.

function keyForm(
  links: Links,
  token: string,
  { kind }: Standing,
  waiting: boolean,
): Html {
  const again = kind === "enrolled" || kind === "server-changed";
  return html`<h2>${
    waiting
      ? "Another key"
      : again
        ? "Add a budget, or give one a new key"
        : "Your Actual key"
  }</h2>
<p>In Actual, signed in as yourself, open the budget, then Settings, General,
Security, API keys, and make a key. It opens that budget only.${
    again
      ? " Paste it here and pick the budget: one you have here gets the new key, so delete its old one in Actual afterwards; another is added beside yours."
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

/**
 * A form for each budget the key opens: one of theirs gets the key, another
 * is added, with the names that needs. `person` is null for whoever has no
 * budget yet.
 */
function pick(
  links: Links,
  token: string,
  budgets: readonly ListedBudget[],
  person: EnrolledPerson | null,
  serverUrl: string,
): Html {
  return html`<h2>${person === null ? "Pick your budget" : "Budgets this key opens"}</h2>
${budgets.map(
  (budget, index) =>
    html`${pickOne(links, token, budget, index, person, serverUrl)}\n`,
)}<p>This server opens the budget once to check that it works, which can take a
moment. Then it keeps your key and password encrypted, and uses them only for you.</p>`;
}

function pickOne(
  links: Links,
  token: string,
  budget: ListedBudget,
  index: number,
  person: EnrolledPerson | null,
  serverUrl: string,
): Html {
  const id = `pick-${index + 1}`;
  const theirs = person === null ? undefined : budgetOf(person, budget.syncId);
  const replaced =
    person === null ? null : replacedBy(person, serverUrl, budget.syncId);
  const has = person?.budgets ?? [];
  const isNew = theirs === undefined && replaced === null && has.length > 0;
  const needsFirst = isNew && has.length === 1 && has[0]?.name === null;
  const empty = (name: string) =>
    html`<input type="hidden" name="${name}" value="">\n`;
  return html`<section class="pick" aria-labelledby="${id}">
<h3 id="${id}">${budget.name === "" ? "(no name)" : budget.name}${budget.encrypted ? " (encrypted)" : null}</h3>
${
  theirs === undefined
    ? null
    : html`<p>You have it here${
        theirs.name === null ? null : html`, as <strong>${theirs.name}</strong>`
      }. This gives it the key you pasted.</p>\n`
}${
  replaced === null
    ? null
    : html`<p>It takes the place of your budget${
        replaced.name === null ? null : html` <strong>${replaced.name}</strong>`
      }, whose key is for the Actual server before${
        replaced.name === null ? null : ", and keeps its name"
      }. Its write tools start off.</p>\n`
}${form(
  links.budget,
  token,
  html`<input type="hidden" name="sync_id" value="${budget.syncId}">
${
  isNew
    ? html`<label for="${id}-name">What to call it</label>
<input id="${id}-name" name="name" type="text" required autocomplete="off" spellcheck="false">
`
    : empty("name")
}${
  needsFirst
    ? html`<label for="${id}-first">And the budget you have now</label>
<input id="${id}-first" name="first_name" type="text" required autocomplete="off" spellcheck="false" value="${FIRST_NAME}">
`
    : empty("first_name")
}${
  budget.encrypted
    ? html`<label for="${id}-password">Its encryption password</label>
<input id="${id}-password" name="encryption_password" type="password" autocomplete="new-password">
`
    : empty("encryption_password")
}${
  isNew
    ? html`<p class="hint">Up to 50 characters. Only you and your AI client see it here.${
        has.length === 1
          ? " From then on your AI client must say which budget each question is about: it is told the names, and a question that names none is refused, never answered from one of them. A chat that is already open may need to start again to see them."
          : null
      }${
        needsFirst
          ? " Naming the one you have stops what your AI client is doing in it right then: ask again if a question or change was under way."
          : null
      }</p>
`
    : null
}<button>${
    theirs !== undefined
      ? "Give it this key"
      : person === null || replaced !== null
        ? "Use this budget"
        : "Add this budget"
  }</button>`,
)}
</section>`;
}

function leave(links: Links, token: string, standing: Standing): Html | null {
  const count = standing.row?.budgets.length ?? 0;
  if (count === 0) return null;
  const several = count > 1;
  return html`<h2>${several ? "Remove all your budgets" : "Remove your key"}</h2>
<p>This server forgets your ${several ? "keys" : "key"} and your AI client stops working at once. Delete
${several ? "them" : "the key"} in Actual too.${
    standing.kind === "disabled"
      ? " You will still need an admin to enroll again."
      : null
  }</p>
<details><summary>I want to remove it</summary>
${form(
  links.remove,
  token,
  html`<button class="danger">${several ? "Remove them all" : "Remove my key"}</button>`,
)}
</details>`;
}
