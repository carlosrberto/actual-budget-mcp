// How an AI app starts the server: the command its configuration takes, as
// the arguments of the app's own command or as JSON. Plain data and text.
//
// Every path is a full one, and PATH is set for npx, which looks for Node in
// it: an app started from the desktop doesn't have the terminal's, and may find
// no Node or another version.

import { ENV } from "../../config.js";

/** The server's name in every app. */
export const SERVER_NAME = "actual-budget-mcp";
const PACKAGE = "@carlosrberto/actual-budget-mcp@latest";

export interface Launch {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** The npm package, by the npx beside the Node that runs setup. */
export const npxLaunch = (nodeDir: string): Launch => ({
  command: `${nodeDir}/npx`,
  args: ["-y", PACKAGE],
  env: { PATH: `${nodeDir}:/usr/bin:/bin` },
});

/** Homebrew's command, which knows its own Node: nothing is looked for. */
export const homebrewLaunch = (command: string): Launch => ({
  command,
  args: [],
  env: {},
});

/** `program`, for one user of the principals file. */
export function launchOf(
  program: Launch,
  from: {
    readonly principalsFile: string;
    readonly principalId: string;
    /** NODE_EXTRA_CA_CERTS: Actual was found with it, and won't be without. */
    readonly extraCaCerts: string | undefined;
  },
): Launch {
  return {
    ...program,
    env: {
      ...program.env,
      [ENV.principalsFile]: from.principalsFile,
      [ENV.principal]: from.principalId,
      ...(from.extraCaCerts ? { NODE_EXTRA_CA_CERTS: from.extraCaCerts } : {}),
    },
  };
}

/** A program and its arguments. */
export type Command = readonly [string, ...string[]];

const variables = (flag: string, { env }: Launch) =>
  Object.entries(env).flatMap(([name, value]) => [flag, `${name}=${value}`]);

/** https://code.claude.com/docs/en/mcp */
export const claudeAdd = (launch: Launch): Command => [
  "claude",
  ...["mcp", "add", "--scope", "user", SERVER_NAME],
  ...variables("-e", launch),
  ...["--", launch.command, ...launch.args],
];

export const CLAUDE_REMOVE: Command = [
  "claude",
  ...["mcp", "remove", SERVER_NAME, "--scope", "user"],
];

/** https://learn.chatgpt.com/docs/extend/mcp */
export const codexAdd = (launch: Launch): Command => [
  "codex",
  ...["mcp", "add", SERVER_NAME],
  ...variables("--env", launch),
  ...["--", launch.command, ...launch.args],
];

/** Fails when Codex has no server of that name. */
export const CODEX_GET: Command = ["codex", "mcp", "get", SERVER_NAME];

/** The `mcpServers` most apps take; `more` is what one of them adds to it. */
export function serversJson(
  { command, args, env }: Launch,
  more: Readonly<Record<string, unknown>> = {},
): string {
  const server = { ...more, command, args, env };
  return JSON.stringify({ mcpServers: { [SERVER_NAME]: server } }, null, 2);
}

/** For `~/.codex/config.toml`. A JSON string of a path is a TOML one too. */
export function codexToml({ command, args, env }: Launch): string {
  const table = `mcp_servers.${SERVER_NAME}`;
  return [
    `[${table}]`,
    `command = ${JSON.stringify(command)}`,
    `args = [${args.map((arg) => JSON.stringify(arg)).join(", ")}]`,
    // Its own limit is 10 seconds, short for a server that opens a budget.
    "startup_timeout_sec = 30",
    "",
    `[${table}.env]`,
    ...Object.entries(env).map(
      ([name, value]) => `${name} = ${JSON.stringify(value)}`,
    ),
  ].join("\n");
}

/** A command as a line for a POSIX shell. */
export const shellLine = (command: Command) =>
  command
    .map((word) =>
      /^[\w@%+=:,./-]+$/.test(word)
        ? word
        : `'${word.replaceAll("'", "'\\''")}'`,
    )
    .join(" ");
