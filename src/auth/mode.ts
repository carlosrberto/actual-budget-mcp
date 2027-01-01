// What an auth mode is to the rest of the server: its name, the
// variables that are its own, and how it is configured and made.
// `modes.ts` lists them; no mode knows another.

import type { Connections } from "../connections/connections.js";
import type { PeopleList } from "../principals/directory.js";
import type { PrincipalMap } from "../principals/map.js";
import type { Env } from "../variables.js";
import type { HttpAuth } from "./types.js";

/** A variable this mode reads; set with a mode that doesn't, the server refuses to start. */
export interface ModeVariable {
  readonly name: string;
  /** Whether the mode needs it. */
  readonly required: boolean;
  /** Its value is a secret, as a password for the provider would be. */
  readonly secret?: true;
  /** What it holds and where to find it, in one sentence. */
  readonly what: string;
  /**
   * Let be, not refused, with another mode: for one that the container
   * image sets whatever the mode.
   */
  readonly mayBeLeftSet?: true;
}

/** What a mode may need to know of the rest of the configuration. */
export interface ModeContext {
  readonly env: Env;
  readonly map: PrincipalMap;
  /** Whether people may enroll themselves too: the map may then be empty. */
  readonly peopleMayEnroll: boolean;
  /** Whether they sign in to this server itself, and there is no provider. */
  readonly passkeysAlone: boolean;
  /** The path this server answers MCP at. */
  readonly mcpPath: string;
  /** Whether a request for this name is let in at all. */
  readonly hostAllowed: (hostname: string) => boolean;
  /** The file a variable names, or a ConfigError that names the variable. */
  readonly readFileOf: (name: string) => {
    readonly path: string;
    readonly text: string;
  };
  /** What a variable is, to end a refusal with. */
  readonly whatOf: (name: string) => string;
}

/** The outside world, as a mode may use it once the server runs. */
export interface AuthDeps {
  /** A file's text as it is now. */
  readonly readFile: (path: string) => Promise<string>;
  /** For a mode that asks a provider something. */
  readonly fetch: typeof globalThis.fetch;
  readonly now: () => Date;
  /** For a mode that knows an identity: who here has it now. */
  readonly people: Pick<PeopleList, "find" | "byId">;
  /** The apps people connected; there only with a mode that needs the page. */
  readonly connections?: Pick<Connections, "find"> | undefined;
  /** Whether a person has an account here; left out where nobody has. */
  readonly hasAccount?: ((personId: string) => boolean) | undefined;
}

/**
 * Whether people may enroll themselves with a mode (the page): not without
 * a provider to sign in at, and always where what they connect is kept in
 * the page's database.
 */
export type PageUse = "never" | "optional" | "required";

/** `Config` is plain data, so a test reads it. */
export interface AuthMode<Config extends { readonly mode: string }> {
  readonly name: Config["mode"];
  /** How it knows who is asking, to follow its name in a list. */
  readonly how: string;
  /** Some may be another mode's too, as the provider's are. */
  readonly variables: readonly ModeVariable[];
  readonly page: PageUse;
  /** Reads the mode's variables; throws a ConfigError when one is wrong. */
  readonly configure: (context: ModeContext) => Config;
  readonly create: (config: Config, deps: AuthDeps) => HttpAuth;
}
