// Adds the server to the AI apps the user chooses: with the app's own
// command, shown first and run after a yes; or, for an app without one, the
// JSON and where it goes. Never changes an app's file itself, as a mistake
// there could break the user's other servers.

import {
  CLAUDE_REMOVE,
  CODEX_GET,
  type Command,
  claudeAdd,
  codexAdd,
  codexToml,
  type Launch,
  SERVER_NAME,
  serversJson,
  shellLine,
} from "./apps.js";
import type { Choice, Questions } from "./questions.js";

export interface Ran {
  /** Null when there is no such program. */
  readonly code: number | null;
  /** What it wrote, on both its outputs. */
  readonly output: string;
}

export interface AppDeps {
  readonly ask: Questions;
  readonly launch: Launch;
  readonly run: (command: Command) => Promise<Ran>;
}

const GUIDE =
  "https://github.com/carlosrberto/actual-budget-mcp/blob/main/docs/setup/on-your-computer.md";

type App =
  "claude-code" | "codex" | "claude-desktop" | "cursor" | "vs-code" | "other";

const APPS: readonly Choice<App | "none">[] = [
  { value: "claude-code", label: "Claude Code" },
  { value: "codex", label: "Codex, or the ChatGPT desktop app" },
  { value: "claude-desktop", label: "Claude Desktop" },
  { value: "cursor", label: "Cursor" },
  { value: "vs-code", label: "VS Code, with Copilot" },
  { value: "other", label: "Another app" },
  { value: "none", label: "None" },
];

/** Asks for one app after another, until there are no more. */
export async function addToApps(deps: AppDeps): Promise<void> {
  let message = "Which app do you want to add it to?";
  for (;;) {
    const app = await deps.ask.choose(message, APPS);
    if (app === "none") return;
    await ADD[app](deps);
    message = "Add it to another app?";
  }
}

const ADD: Record<App, (deps: AppDeps) => Promise<void>> = {
  "claude-code": addToClaudeCode,
  codex: addToCodex,
  "claude-desktop": async (deps) =>
    showJson(
      deps,
      "In Claude Desktop, open Settings, Developer, and choose Edit Config. Put this in the file it opens, then quit Claude Desktop and open it again.",
    ),
  cursor: async (deps) =>
    showJson(deps, "Put this in ~/.cursor/mcp.json, then restart Cursor."),
  // Its two fields: https://code.visualstudio.com/docs/agents/reference/mcp-configuration
  "vs-code": async (deps) =>
    showJson(deps, "Put this in ~/.copilot/mcp-config.json.", {
      type: "stdio",
      tools: ["*"],
    }),
  other: async (deps) =>
    showJson(
      deps,
      "Look in your app's docs for how to add a local MCP server, also called stdio. Most take this.",
    ),
};

function showJson(
  { ask, launch }: AppDeps,
  where: string,
  more?: Readonly<Record<string, unknown>>,
): void {
  ask.note(
    `${where}\nIf the file has other servers, add only the "${SERVER_NAME}" part, beside them. It has no secrets.`,
  );
  ask.toCopy(serversJson(launch, more));
}

/** Shows a command and runs it, if the user agrees; null if it didn't run. */
async function offer(
  { ask, run }: AppDeps,
  app: string,
  command: Command,
): Promise<Ran | null> {
  ask.note(`This adds it to ${app}. It has no secrets.`);
  ask.toCopy(shellLine(command));
  if (!(await ask.yes("Run it now?", true))) {
    ask.note("Not run. You can copy it and run it yourself.");
    return null;
  }
  const ran = await run(command);
  if (ran.code !== null) return ran;
  ask.problem(
    `There is no ${command[0]} command here. If you have ${app}, run the line above in a terminal where it works.`,
  );
  return null;
}

/** Whether it was added, having said so. */
function told({ ask }: AppDeps, app: string, ran: Ran): boolean {
  if (ran.code === 0) {
    ask.done(`Added to ${app}`);
    return true;
  }
  ask.problem(`${app} didn't add it. It says:\n${ran.output.trim()}`);
  return false;
}

const mayReplace = ({ ask }: AppDeps, app: string) =>
  ask.yes(`${app} has an ${SERVER_NAME} already. Replace it?`, false);

async function addToClaudeCode(deps: AppDeps): Promise<void> {
  const app = "Claude Code";
  const command = claudeAdd(deps.launch);
  let ran = await offer(deps, app, command);
  if (ran === null) return;
  // It refuses a name it has (2.1: "already exists in user config").
  if (ran.code !== 0 && ran.output.includes("already exists")) {
    if (!(await mayReplace(deps, app))) return;
    ran = await deps.run(CLAUDE_REMOVE);
    if (ran.code === 0) ran = await deps.run(command);
  }
  told(deps, app, ran);
}

async function addToCodex(deps: AppDeps): Promise<void> {
  const app = "Codex";
  // It replaces a name it has without a word, so this looks first. That only
  // reads, so it isn't asked about.
  const { code } = await deps.run(CODEX_GET);
  if (code === null) {
    deps.ask.note(
      "There is no codex command here. Add this at the end of ~/.codex/config.toml, then restart the app. Make the file if it isn't there. It has no secrets.",
    );
    deps.ask.toCopy(codexToml(deps.launch));
    return;
  }
  if (code === 0 && !(await mayReplace(deps, app))) return;
  const ran = await offer(deps, app, codexAdd(deps.launch));
  if (ran !== null && told(deps, app, ran)) {
    deps.ask.note(
      `Codex waits 10 seconds for a server to start. If it gives up on this one, raise that: ${GUIDE}#codex`,
    );
  }
}
