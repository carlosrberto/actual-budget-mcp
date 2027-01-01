// How someone who signed in stands here: whether they are enrolled, and so
// what the page has for them. Asked anew at each request, as an admin may
// have changed it since.

import type { Found, PeopleList } from "../principals/directory.js";
import { refusalOf } from "./list.js";
import type { EnrolledPerson, People } from "./people.js";
import type { Visitor } from "./visitor.js";

/** What the principals file says of someone it doesn't call "nobody". */
export type InFile = Exclude<Found["kind"], "none">;

export type Standing =
  /**
   * The principals file has them, or can't tell. Only a `person` is given
   * access there: any other answer is a refusal. `row` is there when they
   * enrolled as well: then they are refused until one of the two goes
   * (decision 0025).
   */
  | {
      readonly kind: "in-file";
      readonly file: InFile;
      readonly row: EnrolledPerson | null;
    }
  | { readonly kind: "not-enrolled"; readonly row: null }
  | { readonly kind: "disabled"; readonly row: EnrolledPerson }
  /** Their key was for the Actual server configured before. */
  | { readonly kind: "server-changed"; readonly row: EnrolledPerson }
  | { readonly kind: "enrolled"; readonly row: EnrolledPerson };

export interface StandingDeps {
  readonly people: Pick<People, "find">;
  /** The people of the principals file. */
  readonly file: Pick<PeopleList, "find">;
  readonly serverUrl: string;
}

export function standingOf({ who }: Visitor, deps: StandingDeps): Standing {
  const row = deps.people.find(who);
  const { issuer, claim, identity } = who;
  const inFile = deps.file.find({ issuer, claim, value: identity });
  // Whatever it says of them but "nobody", they aren't to enroll.
  if (inFile.kind !== "none") {
    return { kind: "in-file", file: inFile.kind, row };
  }
  if (row === null) return { kind: "not-enrolled", row };
  switch (refusalOf(row, deps.serverUrl)) {
    case "person-disabled":
      return { kind: "disabled", row };
    case "server-changed":
      return { kind: "server-changed", row };
    case null:
      return { kind: "enrolled", row };
  }
}

/** Whether their AI app is answered: only then is there an app to connect. */
export const isServed = (standing: Standing): boolean =>
  standing.kind === "enrolled" ||
  (standing.kind === "in-file" &&
    standing.file === "person" &&
    standing.row === null);

/**
 * Whether someone may let an app in: null if so. `see-home`: not as they stand,
 * which the first page says, with what to do about it. Someone who enrolled and
 * isn't let in any more has what they have until they are removed, and no more
 * than that.
 */
export function notToConnect(
  visitor: Visitor,
  standing: Standing,
): "see-home" | "not-allowed" | null {
  if (!isServed(standing)) return "see-home";
  return standing.kind === "in-file" || visitor.mayEnroll
    ? null
    : "not-allowed";
}

/** Whether they have budgets here and may add to them. */
export const mayAdd = (visitor: Visitor, standing: Standing): boolean =>
  standing.kind === "enrolled" && notToEnroll(visitor, standing) === null;

/** The pages there are for them besides the first. */
export const pagesFor = (
  visitor: Visitor,
  standing: Standing,
): readonly ("key" | "connect" | "apps")[] => [
  ...(mayAdd(visitor, standing) ? (["key"] as const) : []),
  ...(isServed(standing) ? (["connect"] as const) : []),
  // Those they connected are still theirs to disconnect.
  ...(isServed(standing) || standing.kind === "server-changed"
    ? (["apps"] as const)
    : []),
];

/** Why someone may not give a key here, or null when they may. */
export function notToEnroll(
  { mayEnroll }: Visitor,
  { kind }: Standing,
): "in-the-file" | "person-disabled" | "not-allowed" | null {
  // The file answers only person, none or several today: a source that can
  // answer refused or unavailable needs this refusal's text looked at again.
  if (kind === "in-file") return "in-the-file";
  if (kind === "disabled") return "person-disabled";
  return mayEnroll ? null : "not-allowed";
}
