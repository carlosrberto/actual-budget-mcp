// Whether the principals file says anything of someone but "nobody": whatever it
// says, they aren't to enroll, nor to be linked to another account.

import type { PeopleList } from "../principals/directory.js";
import type { Who } from "./people.js";

/** `file` is null where there is none. */
export const isInFile = (
  file: Pick<PeopleList, "find"> | null,
  { issuer, claim, identity }: Who,
): boolean =>
  file !== null &&
  file.find({ issuer, claim, value: identity }).kind !== "none";
