// The page's own environment variables: their names, and what each is, as
// docs/settings.md says it.

import type { ModeVariable } from "../auth/mode.js";
import { ENV } from "../variables.js";

export const ENROLL_ENV = {
  database: "ACTUAL_ENROLL_DATABASE",
  keyFile: "ACTUAL_ENROLL_KEY_FILE",
  serverUrl: "ACTUAL_ENROLL_SERVER_URL",
  signIn: "ACTUAL_ENROLL_SIGN_IN",
  clientId: "ACTUAL_ENROLL_CLIENT_ID",
  clientSecretFile: "ACTUAL_ENROLL_CLIENT_SECRET_FILE",
  scopes: "ACTUAL_ENROLL_SCOPES",
  claim: "ACTUAL_ENROLL_CLAIM",
  allowed: "ACTUAL_ENROLL_ALLOWED",
  admins: "ACTUAL_ENROLL_ADMINS",
  detailsFile: "ACTUAL_ENROLL_DETAILS_FILE",
} as const;

/** `required`: with the page, which the first one turns on. */
export const ENROLL_VARIABLES: readonly ModeVariable[] = [
  {
    name: ENROLL_ENV.database,
    required: false,
    what: `Turns on the page where users enroll themselves, with the \`oidc\` or \`oauth\` mode: the path of the database it keeps them in, made if it isn't there, in a folder that is. ${ENV.principalsFile} may then be left out.`,
  },
  {
    name: ENROLL_ENV.keyFile,
    required: true,
    what: "The path of the file with the key that seals users' Actual keys in the database, as `enrollment new-key` prints one. Not in the database's folder.",
  },
  {
    name: ENROLL_ENV.serverUrl,
    required: true,
    what: "The Actual server of everyone who enrolls, as this server reaches it, with http:// or https://. Changing it asks everyone for a key again.",
  },
  {
    name: ENROLL_ENV.signIn,
    required: false,
    what: "How users sign in to the page: `provider`, the default, at your OAuth provider; `passkeys`, to this server itself, with no provider; or `both`, where users have one account and sign in either way. The last two are only with the `oauth` mode. With `passkeys`, the settings about a provider can't be set, nor ACTUAL_PRINCIPALS_FILE.",
  },
  {
    name: ENROLL_ENV.clientId,
    required: true,
    what: "The page's own client at the OAuth provider, not the one users' AI apps use, nor one of ACTUAL_OIDC_AUDIENCE. Not with passkeys alone.",
  },
  {
    name: ENROLL_ENV.clientSecretFile,
    required: false,
    what: "The path of a file with that client's secret; left out for a public client.",
  },
  {
    name: ENROLL_ENV.scopes,
    required: false,
    what: "The scopes the page asks the provider for, separated by spaces: `openid profile email` by default. `openid` must be one; add what the claims below need.",
  },
  {
    name: ENROLL_ENV.claim,
    required: false,
    what: "The claim of a sign-in that the two lists below are about: `groups` by default, or a JSON Pointer to one inside another. `email` counts only when the provider says it is verified.",
  },
  {
    name: ENROLL_ENV.allowed,
    required: true,
    what: "Who may enroll: the values of that claim, separated by commas, such as the name of a group. There is no way to say everyone. Not with passkeys alone, where an admin invites each user.",
  },
  {
    name: ENROLL_ENV.admins,
    required: true,
    what: "Who may see the users enrolled, stop them, and turn their writes on: values of the same claim, separated by commas. Not with passkeys alone.",
  },
  {
    name: ENROLL_ENV.detailsFile,
    required: false,
    what: "Only with the `oidc` mode: the path of a file with what users must type in their AI app, such as a client ID, which the page shows to whoever is enrolled, in a box per app if it names them (see docs/enrolling.md).",
  },
];
