// What a connection is good for and for how long (decision 0054). Times are
// in whole seconds, as OAuth and JWTs have them.

/** The one thing a token lets an app do: reach its person's budgets. */
export const SCOPE = "budget";

/** What an app asks for to be renewed; every connection is. */
export const RENEWAL_SCOPE = "offline_access";

/** The claim of an access token that says which connection it is of. */
export const CONNECTION_CLAIM = "connection";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** An access token's life, at most: what the setting may not go above. */
export const MAX_TOKEN_MINUTES = 60;
export const DEFAULT_TOKEN_MINUTES = 60;

/** How long any connection lasts, whatever its use. */
export const MAX_CONNECTION_DAYS = 365;
export const DEFAULT_CONNECTION_DAYS = 180;

/** How long one lasts that no app renews. */
export const IDLE_S = 60 * DAY;

/**
 * How long a refresh token works after it was replaced: for an app that
 * renews twice at once, or never got the answer. Claude waits up to 30
 * seconds for one.
 */
export const GRACE_S = 60;

/** An authorization code's life. RFC 6749, section 4.1.2: 10 minutes at most. */
export const CODE_S = 60;

/** How long someone has to sign in and allow an app. */
export const REQUEST_S = 15 * MINUTE;

/** The two lives that are settings, in seconds. */
export interface Lifetimes {
  readonly accessTokenS: number;
  readonly connectionS: number;
}

export const lifetimesOf = (settings: {
  readonly tokenMinutes: number;
  readonly connectionDays: number;
}): Lifetimes => ({
  accessTokenS: settings.tokenMinutes * MINUTE,
  connectionS: settings.connectionDays * DAY,
});

export const connectionDaysOf = ({ connectionS }: Lifetimes): number =>
  connectionS / DAY;

export const secondsOf = (date: Date): number =>
  Math.floor(date.getTime() / 1000);
