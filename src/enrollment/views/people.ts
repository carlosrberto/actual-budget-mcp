// What an admin sees: the people, and a button for each thing they can do.
// Never a key, a budget's name or a Sync ID: the data here has none. A
// budget is the id the log has for it, which the person sees on their page.

import { type Html, html } from "../html.js";
import type { Links } from "../links.js";
import { access, form, type Layout, page } from "./layout.js";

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

export const STATES: Readonly<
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
    "admin",
    "Users",
    html`<p>Disabling a user cuts them off at once, and they can't enroll again until
you enable them. Removing a user also deletes their key, but if they're still
allowed to enroll, they can come back. The name comes from the sign-in service;
the id is the one in this server's log. A
budget is shown by its id, which its user finds under Details on their own page.
Each starts read-only, until you turn on its write tools.</p>`,
    people.length === 0
      ? html`<p class="note">Nobody has enrolled yet.</p>`
      : html`<div class="users"><table>
<thead><tr>
<th scope="col">User</th>
<th scope="col">${STATE}</th>
<th scope="col">${BUDGETS}</th>
<th scope="col">${ENROLLED}</th>
<th scope="col">${CHANGED}</th>
<th scope="col">Actions</th>
</tr></thead>
<tbody>
${people.map((person) => entry(links, formToken, person))}</tbody>
</table></div>`,
    inFile(fileIds),
  );
}

/** Those whose access the file sets; null when there are none. */
export const inFile = (fileIds: readonly string[]): Html | null =>
  fileIds.length === 0
    ? null
    : html`<h2>In the principals file</h2>
<p>Their access is set in that file, by the server admin. It can't be changed
on this page.</p>
<ul>
${fileIds.map((id) => html`<li><code>${id}</code></li>\n`)}</ul>`;

/** Which of their budgets has a key for the Actual server before. */
export function moved(budgets: Listed["budgets"]): Html {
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

/** On or off, and pressed to send the form that makes it the other. */
export const toggle = (isOn: boolean, name: string) =>
  html`<button class="switch" role="switch" aria-checked="${isOn ? "true" : "false"}" aria-label="${name}"></button>`;

/** Their budgets, each with a switch for its write tools. */
export function budgetsCell(
  links: Links,
  token: string,
  id: string,
  budgets: Listed["budgets"],
  none: string,
): Html {
  if (budgets.length === 0) return html`${none}`;
  return html`<ul class="writes" role="list">
${budgets.map(
  (budget) => html`<li><code>${budget.id}</code>
<div class="switched">${form(
    budget.writes ? links.writesOff : links.writesOn,
    token,
    html`<input type="hidden" name="id" value="${id}"><input type="hidden" name="budget" value="${budget.id}">`,
    toggle(budget.writes, `Write tools for ${budget.id}`),
  )} ${access(budget.writes)}</div></li>
`,
)}</ul>`;
}

function entry(links: Links, token: string, person: Listed): Html {
  const { id, label, state, budgets } = person;
  const hidden = html`<input type="hidden" name="id" value="${id}">`;
  const isOn = state !== "person-disabled";
  return html`<tr>
<th scope="row">${label === "" ? "(no name)" : label}<br><code>${id}</code></th>
<td data-label="${STATE}"><div class="switched">${form(
    isOn ? links.disable : links.enable,
    token,
    hidden,
    toggle(isOn, `Access of ${label === "" ? id : label}`),
  )} <span>${
    state === "server-changed" ? moved(budgets) : STATES[state]
  }${budgets.length > 0 ? null : ", and they removed their key"}</span></div></td>
<td data-label="${BUDGETS}">${budgetsCell(links, token, id, budgets, "None")}</td>
<td class="when" data-label="${ENROLLED}">${when(person.createdAt)}</td>
<td class="when" data-label="${CHANGED}">${when(person.changedAt)}</td>
<td><details class="remove"><summary>Remove</summary>
${form(
  links.adminRemove,
  token,
  hidden,
  html`<button class="danger">Remove this user</button>`,
)}
</details></td>
</tr>
`;
}
