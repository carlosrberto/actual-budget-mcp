// What an admin sees: the people, and a button for each thing they can do.
// Never a key, a budget's name or a Sync ID: the data here has none. A
// budget is the id the log has for it, which the person sees on their page.

import { type Html, html } from "../html.js";
import type { Links } from "../links.js";
import { form, type Layout, page } from "./layout.js";

export interface Listed {
  readonly id: string;
  /** What the provider calls them: to read, never to tell people apart by. */
  readonly label: string;
  readonly state:
    | "enrolled"
    | "person-disabled"
    | "server-changed"
    | "in-the-file-too";
  /** Each budget by the log's id, and whether it may be changed. */
  readonly budgets: readonly {
    readonly id: string;
    readonly writes: boolean;
    /** Its key is for an Actual server this server no longer uses. */
    readonly elsewhere: boolean;
  }[];
  readonly createdAt: string;
  readonly changedAt: string;
}

export interface PeopleView {
  readonly formToken: string;
  readonly people: readonly Listed[];
  readonly fileIds: readonly string[];
}

const STATES: Readonly<
  Record<Exclude<Listed["state"], "server-changed">, string>
> = {
  enrolled: "Enrolled",
  "person-disabled": "Disabled",
  "in-the-file-too":
    "Refused: they are in the principals file too; remove them from one of the two",
};

// A column's name, and the same beside its value where the table has no room.
const STATE = "State";
const BUDGETS = "Budgets and write tools";
const ENROLLED = "Enrolled";
const CHANGED = "Last changed";

export function peoplePage(
  layout: Layout,
  { formToken, people, fileIds }: PeopleView,
): Html {
  const { links } = layout;
  return page(
    layout,
    "People",
    html`<p>Disabling someone cuts them off at once, and they can't enroll again until
you enable them. Removing someone also deletes their key, but if they're still
allowed to enroll, they can come back. The name comes from the sign-in service;
the id is the one in this server's log. Write tools are turned on for each
budget alone, which is named by its id in the log: the person sees it on their
page. Every budget added starts with them off.</p>`,
    people.length === 0
      ? html`<p class="note">Nobody has enrolled yet.</p>`
      : html`<div class="people"><table>
<thead><tr>
<th scope="col">Person</th>
<th scope="col">${STATE}</th>
<th scope="col">${BUDGETS}</th>
<th scope="col">${ENROLLED}</th>
<th scope="col">${CHANGED}</th>
<th scope="col">Actions</th>
</tr></thead>
<tbody>
${people.map((person) => entry(links, formToken, person))}</tbody>
</table></div>`,
    fileIds.length === 0
      ? null
      : html`<h2>In the principals file</h2>
<p>Their access is set in that file, by the server admin. It can't be changed
on this page.</p>
<ul>
${fileIds.map((id) => html`<li><code>${id}</code></li>\n`)}</ul>`,
  );
}

/** Which of their budgets has a key for the Actual server before. */
function moved(budgets: Listed["budgets"]): Html {
  const away = budgets.filter(({ elsewhere }) => elsewhere);
  if (budgets.length <= 1) {
    return html`Refused: their key is for a different Actual server; they need to paste a new one`;
  }
  return html`Refused: the key of ${away.map(
    ({ id }, index) => html`${index === 0 ? null : ", "}<code>${id}</code>`,
  )} is for a different Actual server; they need to give ${
    away.length === 1 ? "it" : "each"
  } a new one, or remove ${away.length === 1 ? "it" : "them"}`;
}

/** To the minute, in UTC. */
const when = (at: string) => `${at.slice(0, 16).replace("T", " ")} UTC`;

function entry(links: Links, token: string, person: Listed): Html {
  const { id, label, state, budgets } = person;
  const hidden = (more: Html | null = null) =>
    html`<input type="hidden" name="id" value="${id}">${more}`;
  const button = (action: string, text: string, kind = "quiet") =>
    form(
      action,
      token,
      html`${hidden()}
<button class="${kind}">${text}</button>`,
    );
  return html`<tr>
<th scope="row">${label === "" ? "(no name)" : label}<br><code>${id}</code></th>
<td data-label="${STATE}">${
    state === "server-changed" ? moved(budgets) : STATES[state]
  }${budgets.length > 0 ? null : ", and they removed their key"}</td>
<td data-label="${BUDGETS}">${
    budgets.length === 0
      ? "None"
      : html`<ul class="writes" role="list">
${budgets.map(
  (budget) => html`<li><code>${budget.id}</code> ${budget.writes ? "On" : "Off"}
${form(
  budget.writes ? links.writesOff : links.writesOn,
  token,
  hidden(html`<input type="hidden" name="budget" value="${budget.id}">`),
  html`
<button class="quiet">${budget.writes ? "Disable write tools" : "Enable write tools"}<span class="visually-hidden"> for ${budget.id}</span></button>`,
)}</li>
`,
)}</ul>`
  }</td>
<td class="when" data-label="${ENROLLED}">${when(person.createdAt)}</td>
<td class="when" data-label="${CHANGED}">${when(person.changedAt)}</td>
<td><div class="actions">
${
  state === "person-disabled"
    ? button(links.enable, "Enable")
    : button(links.disable, "Disable")
}
</div>
<details><summary>Remove</summary>
${button(links.adminRemove, "Remove this person", "danger")}
</details></td>
</tr>
`;
}
