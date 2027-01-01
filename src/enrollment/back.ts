// Where someone goes back to once they showed it is them: a page from the list
// here, and the person it is about if it is of one. Never an address, which
// could be anyone's.

import type { Links } from "./links.js";

const PLACES = {
  passkeys: "signInOptions",
  add: "addPasskey",
  link: "linkAccount",
  users: "admin",
  invite: "invite",
  role: "role",
  reset: "reset",
} as const satisfies Record<string, keyof Links>;

type Place = keyof typeof PLACES;

export interface Back {
  readonly to: Place;
  readonly id?: string | undefined;
}

const isPersonId = (text: string) => /^u-[0-9a-f]{16}$/.test(text);

/** Whether it is about someone else's access, not how they sign in. */
export const isOfOthers = ({ to }: Back): boolean =>
  ["users", "invite", "role", "reset"].includes(to);

export const addressOf = (links: Links, { to, id }: Back): string =>
  id === undefined ? links[PLACES[to]] : `${links[PLACES[to]]}?id=${id}`;

export const queryOf = ({ to, id }: Back): string =>
  new URLSearchParams({ to, ...(id === undefined ? {} : { id }) }).toString();

export function backFrom(query: URLSearchParams): Back {
  const to = query.get("to") ?? "";
  const id = query.get("id") ?? "";
  return {
    to: Object.hasOwn(PLACES, to) ? (to as Place) : "passkeys",
    ...(isPersonId(id) ? { id } : {}),
  };
}
