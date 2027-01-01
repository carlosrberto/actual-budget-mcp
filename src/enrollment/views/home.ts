// What someone signed in sees: how they stand, and the forms for it.

import type { ListedBudget } from "../../actual/types.js";
import { budgetId } from "../../principals/budget-names.js";
import { type Html, html } from "../html.js";
import type { Links } from "../links.js";
import type { EnrolledBudget, EnrolledPerson } from "../people.js";
import { type InFile, isServed, type Standing } from "../standing.js";
import { keyStep } from "./key.js";
import { access, form, type Layout, page } from "./layout.js";
import { TITLE } from "./pages.js";
import { steps } from "./steps.js";

export interface Home {
  readonly standing: Standing;
  readonly formToken: string;
  /** Whether they may give a key now. */
  readonly mayEnroll: boolean;
  /** What the key they just pasted opens, when one is waiting. */
  readonly budgets: readonly ListedBudget[] | null;
  /** The Actual server keys are given for now. */
  readonly serverUrl: string;
  /** The app they were connecting, which still waits. */
  readonly onward: Onward | null;
}

export interface Onward {
  readonly name: string;
  /** To the page that asks whether to let it in. */
  readonly link: string;
}

export function homePage(layout: Layout, home: Home): Html {
  const { links } = layout;
  const { standing, mayEnroll, budgets, formToken, serverUrl } = home;
  const { onward } = home;
  const isAdmin = layout.signedIn?.isAdmin === true;
  const { kind, row } = standing;
  const isEnrolled = kind === "enrolled";
  const mine = isEnrolled || kind === "server-changed" ? row : null;
  const person = mine !== null && mine.budgets.length > 0 ? mine : null;
  const several = (person?.budgets.length ?? 0) > 1;
  return page(
    layout,
    "home",
    titleOf(standing, person),
    person === null && mayEnroll
      ? steps(budgets === null ? "key" : "budget")
      : null,
    onward === null || !(isServed(standing) || mayEnroll)
      ? null
      : goOn(onward, isServed(standing)),
    how(links, standing, mayEnroll, isAdmin, serverUrl),
    isEnrolled && mayEnroll && budgets !== null
      ? html`<p class="note">The key you pasted opens another budget. <a href="${links.key}">See what it opens</a></p>`
      : null,
    person === null
      ? null
      : yours(links, formToken, person, serverUrl, isEnrolled && mayEnroll),
    isEnrolled
      ? html`<p class="next">${
          mayEnroll
            ? html`<a class="button" href="${links.key}">Add a budget</a>\n`
            : null
        }<a class="button quiet" href="${links.connect}">Connect an app</a></p>`
      : null,
    mayEnroll && !isEnrolled
      ? keyStep(links, { formToken, budgets, person, serverUrl })
      : null,
    row === null || (person !== null && !several)
      ? null
      : leave(links, formToken, standing),
  );
}

function titleOf(standing: Standing, person: EnrolledPerson | null): string {
  if (person !== null) {
    return person.budgets.length > 1 ? "Your budgets" : "Your budget";
  }
  return standing.kind === "in-file" && isServed(standing)
    ? "Your budget is connected"
    : TITLE;
}

const goOn = ({ name, link }: Onward, isReady: boolean) =>
  isReady
    ? html`<p class="note"><strong>${name}</strong> is waiting for your answer. <a href="${link}">Go on connecting it</a></p>`
    : html`<p class="note">You were connecting <strong>${name}</strong>. Add your budget first; then you go on to it from here.</p>`;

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
 * `isAdmin`: whether they would only be told to ask themselves.
 * `serverUrl`: the Actual server keys are given for now.
 */
function how(
  links: Links,
  standing: Standing,
  mayEnroll: boolean,
  isAdmin: boolean,
  serverUrl: string,
): Html {
  switch (standing.kind) {
    case "in-file":
      if (standing.file !== "person") {
        return problem(FILE_PROBLEMS[standing.file]);
      }
      return standing.row === null
        ? html`<p>It's set in the server's configuration file, so you can't change it here. To use it in an AI app, go to <a href="${links.connect}">Connect an app</a>.</p>${
            isAdmin
              ? null
              : html`
<p>To change it, ask the server admin.</p>`
          }`
        : problem(
            "You have access twice, so this server refuses you: once in the server's configuration, and once because you enrolled here. Remove your key below, or ask the server admin to take you out of the configuration.",
          );
    case "not-enrolled":
      return mayEnroll
        ? html`<p>You aren't connected yet. It takes a key from Actual, and a budget.</p>`
        : problem(
            "You can't enroll here with the account you signed in with. Ask the server admin to let you in, or sign out and sign in with another account.",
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
Your AI app is refused until ${away.length === 1 ? "it is" : "each is"} given a key from the server now,
below, or removed.</p>`;
}

/** Their budgets, and what they can do to each. */
function yours(
  links: Links,
  token: string,
  person: EnrolledPerson,
  serverUrl: string,
  mayReplace: boolean,
): Html {
  const count = person.budgets.length;
  return html`${
    count > 1
      ? html`<p>Say the name in each question, so your AI app knows which budget it is about.</p>\n`
      : null
  }<ul class="budgets" role="list">
${person.budgets.map(
  (budget, index) =>
    html`${budgetItem(links, token, budget, { index, count, serverUrl, mayReplace })}\n`,
)}</ul>`;
}

interface Place {
  readonly index: number;
  readonly count: number;
  readonly serverUrl: string;
  /** Whether they may paste a new key for it on the page for that. */
  readonly mayReplace: boolean;
}

function budgetItem(
  links: Links,
  token: string,
  budget: EnrolledBudget,
  { index, count, serverUrl, mayReplace }: Place,
): Html {
  const several = count > 1;
  const { syncId, name, writes, createdAt } = budget;
  const id = `budget-${index + 1}`;
  const hidden = html`<input type="hidden" name="sync_id" value="${syncId}">`;
  return html`<li class="budget" aria-labelledby="${id}">
<div class="title"><h2 id="${id}">${name ?? "No name yet"}</h2> ${access(writes)}</div>
<p class="hint">Added ${createdAt.slice(0, 10)}</p>
${
  budget.serverUrl === serverUrl
    ? null
    : html`<p class="note problem">${
        several
          ? "Its key is for an Actual server this server no longer uses. Give it a key from the server now below, or remove it."
          : "Its key is for an Actual server this server no longer uses. Paste a key from the server now below, and pick the budget there: it takes this one's place."
      }</p>\n`
}<div class="choices">
<details name="${id}"><summary>Rename</summary>
${form(
  links.rename,
  token,
  html`${hidden}
<label for="${id}-name">New name</label>
<input id="${id}-name" name="name" type="text" required autocomplete="off" spellcheck="false" value="${name ?? ""}">
<button>Save the name</button>`,
)}
</details>${
    mayReplace ? html`\n<a href="${links.key}">Replace the key</a>` : null
  }
<details name="${id}"><summary>Details</summary>
<dl>
<dt>What your AI app can do</dt><dd>${
    writes
      ? "Read this budget, and change it with the write tools."
      : "Read this budget. Only an admin of this server can turn on its write tools."
  }</dd>
<dt>Sync ID</dt><dd><code>${syncId}</code></dd>
<dt>Its id, for an admin of this server</dt><dd><code>${budgetId(syncId)}</code></dd>
</dl>
</details>
<details class="remove" name="${id}"><summary>Remove</summary>
${
  several
    ? html`<p>Your AI app stops reaching this budget at once; the others stay. Delete its
key in Actual too.${
        count === 2
          ? " With one budget left, your AI app names none again: a chat that is already open may need to start again."
          : null
      }</p>
${form(
  links.removeBudget,
  token,
  html`${hidden}
<button class="danger">Remove this budget</button>`,
)}`
    : removeKey(links, token)
}
</details>
</div>
</li>`;
}

/** For the one budget they have: they leave with it. */
const removeKey = (links: Links, token: string) =>
  html`<p>This server forgets your key and your AI app stops working at once. Delete the
key in Actual too.</p>
${form(links.remove, token, html`<button class="danger">Remove my key</button>`)}`;

function leave(links: Links, token: string, standing: Standing): Html | null {
  const count = standing.row?.budgets.length ?? 0;
  if (count === 0) return null;
  const several = count > 1;
  return html`<h2>${several ? "Remove all your budgets" : "Remove your key"}</h2>
<p>This server forgets your ${several ? "keys" : "key"} and your AI app stops working at once. Delete
${several ? "them" : "the key"} in Actual too.${
    standing.kind === "disabled"
      ? " You will still need an admin to enroll again."
      : null
  }</p>
<details><summary>${several ? "I want to remove them all" : "I want to remove it"}</summary>
${form(
  links.remove,
  token,
  html`<button class="danger">${several ? "Remove them all" : "Remove my key"}</button>`,
)}
</details>`;
}
