// What an admin sees where people have an account here: everyone, the
// invitations nobody used yet, and the pages that ask before a link is made or
// an admin is. Never a key, a budget's name or a Sync ID: the data here has
// none.

import { type Html, html } from "../html.js";
import type { Links } from "../links.js";
import { form, type Layout, onceField, page } from "./layout.js";
import {
  budgetsCell,
  inFile,
  type Listed,
  moved,
  STATES,
  toggle,
} from "./people.js";
import { dayOf, momentOf } from "./times.js";

export interface ListedUser {
  readonly id: string;
  /** As they gave it: to read, never to tell people apart by. */
  readonly name: string;
  /** By the mark that other admins can change. */
  readonly isAdmin: boolean;
  /** By their group at the provider, when they last signed in there. */
  readonly isAdminThere: boolean;
  readonly hasPasskey: boolean;
  /** Whether they can sign in at the provider. */
  readonly isLinked: boolean;
  /** The principals file says what they have, so there is nothing to reset. */
  readonly isByFile: boolean;
  readonly state: Listed["state"];
  readonly budgets: Listed["budgets"];
  readonly joinedAt: number;
}

const howTheySignIn = ({ hasPasskey, isLinked }: ListedUser): string => {
  if (!isLinked) return hasPasskey ? "Passkey" : "No passkey";
  return hasPasskey ? "Passkey and sign-in service" : "Sign-in service";
};

export interface UsersView {
  readonly formToken: string;
  /** Whose page it is. */
  readonly own: string;
  readonly users: readonly ListedUser[];
  readonly waiting: readonly {
    readonly id: string;
    readonly name: string;
    readonly createdAt: number;
    readonly endsAt: number;
  }[];
  /** Whether people sign in at a provider too. */
  readonly hasProvider: boolean;
  /** The people of the principals file. */
  readonly fileIds: readonly string[];
}

export function usersPage(
  layout: Layout,
  { formToken, own, users, waiting, hasProvider, fileIds }: UsersView,
): Html {
  const { links } = layout;
  return page(
    layout,
    "admin",
    "Users",
    html`<p>Disabling a user cuts them off at once. Removing one also deletes their key and their passkeys. Each budget starts read-only, until you turn on its write tools.</p>
${
  hasProvider
    ? html`<p class="note">Removing someone at your sign-in service doesn't stop their passkey. Disable them here too.</p>
<p class="hint">Someone you remove here can come back while the sign-in service still lets them in. To keep them out, disable them.</p>
`
    : null
}<p class="next"><a class="button" href="${links.invite}">Invite someone</a></p>
<div class="users"><table>
<thead><tr>
<th scope="col">User</th>
<th scope="col">State</th>
<th scope="col">Role</th>
<th scope="col">Budgets and write tools</th>
<th scope="col">Joined</th>
<th scope="col">Actions</th>
</tr></thead>
<tbody>
${users.map((user) => entry(links, formToken, user, user.id === own))}</tbody>
</table></div>`,
    waiting.length === 0
      ? null
      : html`
<h2>Waiting to join</h2>
<ul class="budgets" role="list">
${waiting.map(
  ({ id, name, createdAt, endsAt }, index) =>
    html`<li class="budget" aria-labelledby="waiting-${index + 1}"><div class="title"><h2 id="waiting-${index + 1}">${name}</h2></div>
<p class="hint">Invited ${dayOf(createdAt)}. The link works until ${momentOf(endsAt)}.</p>
${form(
  links.cancelInvitation,
  formToken,
  html`<input type="hidden" name="id" value="${id}">
<button class="danger">Cancel the invitation</button>`,
)}</li>
`,
)}</ul>`,
    inFile(fileIds),
  );
}

const stateText = ({ state, budgets }: ListedUser) => {
  switch (state) {
    case "server-changed":
      return moved(budgets);
    case "enrolled":
      return "Enabled";
    default:
      return STATES[state];
  }
};

function entry(
  links: Links,
  token: string,
  user: ListedUser,
  isOwn: boolean,
): Html {
  const { id, name, state, budgets, isAdmin, isAdminThere } = user;
  const hidden = html`<input type="hidden" name="id" value="${id}">`;
  const isOn = state !== "person-disabled";
  return html`<tr>
<th scope="row">${name}${isOwn ? " (you)" : null}<br><code>${id}</code><p class="hint how">${howTheySignIn(user)}</p></th>
<td data-label="State"><div class="switched">${form(
    isOn ? links.disable : links.enable,
    token,
    hidden,
    toggle(isOn, `Access of ${name}`),
  )} <span>${stateText(user)}</span></div></td>
<td data-label="Role">${isAdmin || isAdminThere ? "Admin" : "User"}${
    isAdminThere && !isAdmin
      ? html`<p class="hint how">By their group at the sign-in service</p>`
      : null
  }</td>
<td data-label="Budgets and write tools">${budgetsCell(links, token, id, budgets, "None yet")}</td>
<td class="when" data-label="Joined">${dayOf(user.joinedAt)}</td>
<td>${
    isOwn
      ? null
      : html`<p><a href="${links.role}?id=${id}">${isAdmin ? "Remove as admin" : "Make admin"}</a></p>`
  }${
    isOwn || user.isByFile
      ? null
      : html`<p><a href="${links.reset}?id=${id}">Reset sign-in</a></p>`
  }<details class="remove"><summary>Remove</summary>
${form(links.adminRemove, token, hidden, html`<button class="danger">Remove this user</button>`)}
</details></td>
</tr>
`;
}

export const invitePage = (
  layout: Layout,
  { formToken, once }: { readonly formToken: string; readonly once: string },
): Html =>
  page(
    layout,
    "admin",
    "Invite someone",
    html`<p>You get a link to send them. They open it, create their passkey, and add their own budget.</p>`,
    form(
      layout.links.invite,
      formToken,
      html`${onceField(once)}<label for="name">Their name</label>
<input type="text" id="name" name="name" required maxlength="100" autocomplete="off" spellcheck="false">
<p class="hint">They can change it.</p>
${answers(layout.links, "Create the link")}`,
    ),
  );

/** A link just made: the one time it is shown. */
export function linkPage(
  layout: Layout,
  link: {
    readonly kind: "invitation" | "reset";
    readonly name: string;
    readonly address: string;
    readonly endsAt: number;
  },
): Html {
  const { name } = link;
  const isInvitation = link.kind === "invitation";
  const until = momentOf(link.endsAt);
  return page(
    layout,
    "admin",
    `Send this link to ${name}`,
    html`<dl class="copy"><dt>${
      isInvitation ? "Invitation link" : "Link to create a new passkey"
    }</dt><dd><code>${link.address}</code></dd></dl>
<p>It works once, until ${until}. ${
      isInvitation ? null : `Nothing changes for ${name} until it's used. `
    }Send it privately: whoever opens it first can use it.</p>
<p>Copy it now. You won't see it again, but you can ${
      isInvitation ? "cancel it and create another" : "create another"
    }.</p>
<p class="next"><a class="button" href="${layout.links.admin}">Done</a></p>`,
  );
}

interface Asked extends ListedUser {
  readonly formToken: string;
}

export const rolePage = (
  layout: Layout,
  { formToken, id, name, isAdmin, isAdminThere }: Asked,
): Html =>
  page(
    layout,
    "admin",
    isAdmin ? `Remove ${name} as an admin?` : `Make ${name} an admin?`,
    isAdmin
      ? html`<p>They keep their own budgets and apps. Links they made for other people stop working.</p>${
          isAdminThere
            ? html`
<p class="note">Their group at the sign-in service still makes them an admin, whenever they sign in there.</p>`
            : null
        }`
      : html`${
          isAdminThere
            ? html`<p>${name} is an admin by their group at the sign-in service. This makes them an admin here too, whichever way they sign in.</p>
`
            : null
        }<p>Admins can invite, disable and remove users, turn write tools on, add apps, and make other users admins.</p>
<p>They can't see anyone else's budgets or keys.</p>`,
    form(
      layout.links.role,
      formToken,
      html`<input type="hidden" name="id" value="${id}">
<input type="hidden" name="role" value="${isAdmin ? "user" : "admin"}">
${answers(layout.links, isAdmin ? "Remove as admin" : "Make admin")}`,
    ),
  );

export const resetPage = (
  layout: Layout,
  {
    formToken,
    once,
    id,
    name,
    hasProvider,
  }: Asked & { readonly once: string; readonly hasProvider: boolean },
): Html =>
  page(
    layout,
    "admin",
    `Reset ${name}'s sign-in?`,
    hasProvider
      ? html`<p>Do this only if ${name} can't sign in any more: not with a passkey, a recovery code or the sign-in service. You get a new link to send them.</p>
<p class="note problem">When ${name} uses the link, their old passkeys, recovery codes and saved Actual keys are deleted, and their apps and their account at the sign-in service are disconnected. They'll need to connect their budgets and apps again, and to link that account again to sign in with it.</p>`
      : html`<p>Do this only if ${name} can't use any passkey and has no recovery codes. You get a new link to send them.</p>
<p class="note problem">When ${name} uses the link, their old passkeys, recovery codes and saved Actual keys are deleted, and their apps are disconnected. They'll need to connect their budgets and apps again.</p>`,
    form(
      layout.links.reset,
      formToken,
      html`${onceField(once)}<input type="hidden" name="id" value="${id}">
${answers(layout.links, "Create the link")}`,
    ),
    html`<p class="hint">Their keys are deleted so that an admin can't use the link to read their budgets.</p>`,
  );

const answers = (links: Links, button: string) =>
  html`<div class="answers"><button>${button}</button><a class="button quiet" href="${links.admin}">Cancel</a></div>`;
