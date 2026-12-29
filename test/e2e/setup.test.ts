// `setup` as a person runs it: the built program in a terminal, its
// questions answered with keys, against the real Actual. What it saves then
// starts a server that reads the budget. No secret reaches the screen.
//
// The terminal is Python's `pty`, as Node has none of its own; CI's machines
// and macOS's developer tools have Python.

import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, expect, it } from "vitest";
import { COPY_PREFIX } from "../../src/actual/copies.js";
import { ENV } from "../../src/config.js";
import { context } from "./helpers.js";
import { leakedSecrets, startServer } from "./mcp.js";

const { userA, userB, serverUrl, serverEntry } = context();
const ENTER = "\r";
const DOWN = "\x1b[B";
const CTRL_C = "\x03";
const PTY =
  "import os, pty, sys; sys.exit(os.waitstatus_to_exitcode(pty.spawn(sys.argv[1:])))";

/** A new `pty` has no size, and Clack would wrap at no columns. */
const SIZED = 'stty cols 120 rows 50 && exec "$@"';

let home: string;
let child: ChildProcess | undefined;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "e2e-setup-"));
});
afterEach(async () => {
  child?.kill("SIGKILL");
  await rm(home, { recursive: true, force: true });
});

function setup() {
  const started = spawn(
    "python3",
    [
      "-c",
      PTY,
      "sh",
      "-c",
      SIZED,
      "sh",
      process.execPath,
      serverEntry,
      "setup",
    ],
    {
      env: {
        PATH: process.env.PATH ?? "",
        NODE_ENV: "production",
        TERM: "xterm",
        HOME: home,
        TMPDIR: home,
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  child = started;
  let screen = "";
  let read = 0;
  started.stdout.setEncoding("utf8");
  started.stdout.on("data", (chunk: string) => {
    screen += chunk;
  });
  const exited = new Promise<number | null>((resolve) => {
    started.on("close", resolve);
  });
  /** Waits for a text after the last one waited for. */
  const sees = async (text: string) => {
    for (const end = Date.now() + 30_000; Date.now() < end; await sleep(20)) {
      const at = stripVTControlCharacters(screen).indexOf(text, read);
      if (at < 0) continue;
      read = at + text.length;
      return;
    }
    // Only what it waited for: the screen may have what it shouldn't.
    throw new Error(`setup never said: ${text}`);
  };
  return {
    sees,
    async answer(question: string, ...keys: string[]) {
      await sees(question);
      for (const key of keys) {
        await sleep(50);
        started.stdin.write(key);
      }
    },
    screen: () => screen,
    exited,
  };
}

const principalsFile = () =>
  join(home, ".config", "actual-budget-mcp", "principals.json");

async function accountIds() {
  const server = await startServer({
    [ENV.principalsFile]: principalsFile(),
    [ENV.principal]: "user-a",
  });
  try {
    const result = await server.client.callTool({
      name: "list_accounts",
      arguments: {},
    });
    const { accounts } = result.structuredContent as unknown as {
      accounts: { id: string }[];
    };
    return accounts.map(({ id }) => id);
  } finally {
    await server.close();
  }
}

it("connects a budget that the server then reads, and swaps it for an encrypted one", async () => {
  const first = setup();
  await first.answer("Actual's address", `${serverUrl}/budget`, ENTER);
  await first.sees("Found Actual 26.12.0");
  await first.answer("The API key", userB.apiKey.slice(0, -1), ENTER);
  await first.sees("It is not an Actual API key");
  await first.answer("", userA.apiKey, ENTER);
  await first.sees("Saved in");
  await first.answer("Which app", DOWN.repeat(6), ENTER);
  expect(await first.exited).toBe(0);
  expect(Object.values(userA.accountIds)).toEqual(
    expect.arrayContaining(await accountIds()),
  );

  const again = setup();
  await again.answer("What do you want to do?", DOWN, ENTER);
  await again.answer("What do you want to change", DOWN.repeat(3), ENTER);
  await again.answer("Replace the budget", "y");
  await again.answer("Actual's address", ENTER);
  await again.answer("The API key", userB.apiKey, ENTER);
  await again.answer("encryption password", "not it", ENTER);
  await again.sees("The budget needs its encryption password");
  await again.answer("password", userB.encryptionPassword ?? "", ENTER);
  await again.sees("Saved");
  await again.answer("What do you want to do?", DOWN.repeat(3), ENTER);
  expect(await again.exited).toBe(0);
  expect(Object.values(userB.accountIds)).toEqual(
    expect.arrayContaining(await accountIds()),
  );

  const secrets = [userA.apiKey, userB.apiKey, userB.encryptionPassword ?? ""];
  const said = first.screen() + again.screen();
  expect(leakedSecrets(said, secrets)).toEqual([]);
  expect(
    leakedSecrets(await readFile(principalsFile(), "utf8"), secrets),
  ).toEqual([]);
  // No decrypted copy of a budget stays.
  expect(
    (await readdir(home)).filter((name) => name.startsWith(COPY_PREFIX)),
  ).toEqual([]);
});

it("stops on Ctrl+C with nothing saved, and says so in its exit code", async () => {
  const stopped = setup();
  await stopped.answer("Actual's address", serverUrl, ENTER);
  await stopped.answer("The API key", CTRL_C);
  await stopped.sees("Nothing was saved");
  expect(await stopped.exited).toBe(1);
  // Clack's own exit, while the key is being checked.
  const midway = setup();
  await midway.answer("Actual's address", serverUrl, ENTER);
  await midway.answer("The API key", userA.apiKey, ENTER);
  await midway.answer("Checking the key", CTRL_C);
  await midway.sees("Stopped.");
  expect(await midway.exited).toBe(1);
  expect(await readdir(home)).not.toContain(".config");
  // And while a budget is open: its copy goes with the worker.
  const opening = setup();
  await opening.answer("Actual's address", serverUrl, ENTER);
  await opening.answer("The API key", userA.apiKey, ENTER);
  await opening.answer("Opening", CTRL_C);
  await opening.sees("Stopped.");
  expect(await opening.exited).toBe(1);
  await expect.poll(async () => readdir(home), { timeout: 10_000 }).toEqual([]);
});
