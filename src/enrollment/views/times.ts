// Times as the pages say them, in UTC.

const textOf = (at: Date | number) =>
  (typeof at === "number" ? new Date(at * 1000) : at).toISOString();

/** A day; a number is in seconds, as the database has it. */
export const dayOf = (at: Date | number): string => textOf(at).slice(0, 10);

/** To the minute, without its day. */
export const timeOf = (at: Date | number): string =>
  `${textOf(at).slice(11, 16)} UTC`;

export const momentOf = (at: Date | number): string =>
  `${dayOf(at)} ${timeOf(at)}`;
