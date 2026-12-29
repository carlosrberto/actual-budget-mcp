// Giving this server a key: the form for one, and what the key opens. All a
// new user has to do is here, on their first page; whoever has a budget finds
// it on a page of its own.

import type { ListedBudget } from "../../actual/types.js";
import { type Html, html } from "../html.js";
import type { Links } from "../links.js";
import { budgetOf, type EnrolledPerson, replacedBy } from "../people.js";
import { form, type Layout, page } from "./layout.js";

/**
 * What the one budget someone has is called once they add another, unless
 * they type a name for it: shown in the form, so they see it (decision 0042).
 */
export const FIRST_NAME = "First budget";

export interface KeyStep {
  readonly formToken: string;
  /** What the key they just pasted opens, when one is waiting. */
  readonly budgets: readonly ListedBudget[] | null;
  /** Theirs, when they have budgets here. */
  readonly person: EnrolledPerson | null;
  /** The Actual server keys are given for now. */
  readonly serverUrl: string;
}

export const addPage = (layout: Layout, step: KeyStep): Html =>
  page(layout, "key", "Add a budget", keyStep(layout.links, step));

export function keyStep(links: Links, step: KeyStep): Html {
  const { formToken, budgets, person, serverUrl } = step;
  return html`${
    budgets === null ? null : pick(links, formToken, budgets, person, serverUrl)
  }${keyForm(links, formToken, person !== null, budgets !== null)}`;
}

// Both secrets are typed as a new password: a browser ignores `off` for one,
// and would fill in what it keeps for this site.

function keyForm(
  links: Links,
  token: string,
  again: boolean,
  waiting: boolean,
): Html {
  return html`<h2>${waiting ? "Another key" : again ? "Paste a key" : "Your Actual key"}</h2>
<p>In Actual, signed in as yourself, open the budget, then Settings, General,
Security, API keys, and make a key. It opens that budget only.${
    again
      ? " To replace the key of a budget you have here, paste its new key the same way, then delete the old one in Actual."
      : null
  }</p>
${form(
  links.key,
  token,
  html`<label for="api_key">API key</label>
<input id="api_key" name="api_key" type="password" required autocomplete="new-password" spellcheck="false" placeholder="actual_…">
<button${waiting ? html` class="quiet"` : null}>Check the key</button>`,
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
    ? html`<p class="hint">Up to 50 characters. Only you and your AI app see it here.${
        has.length === 1
          ? " From then on your AI app must say which budget each question is about: it is told the names, and a question that names none is refused, never answered from one of them. A chat that is already open may need to start again to see them."
          : null
      }${
        needsFirst
          ? " Naming the one you have stops what your AI app is doing in it right then: ask again if a question or change was under way."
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
