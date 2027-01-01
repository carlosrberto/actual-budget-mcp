// A headless Chrome with a profile of its own, over the DevTools protocol: for
// what only a real browser can show, and for the docs' pictures
// (scripts/enroll-pictures.ts). Never the browser of whoever runs it, nor
// their passkeys. CHROME is its path, if it isn't found.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const MAX_SAID = 10_000;

export type Send = <T = unknown>(method: string, params?: object) => Promise<T>;

export interface Tab {
  readonly send: Send;
}

export interface Chrome {
  /** The one it opens with. */
  readonly first: Tab;
  /** One that shares nothing with the others, as another person's browser. */
  newPerson(): Promise<Tab>;
  stop(): Promise<void>;
}

function chromePath(): string {
  const found = [
    process.env.CHROME,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].find((path) => path !== undefined && existsSync(path));
  if (found === undefined) throw new Error("no Chrome: set CHROME to its path");
  return found;
}

/**
 * Chrome writes the port it took in its profile, once it listens. What it said
 * is shown when it doesn't: nothing else tells why.
 */
async function portOf(
  profile: string,
  { hasEnded, said }: { hasEnded(): boolean; said(): string },
): Promise<string> {
  const file = join(profile, "DevToolsActivePort");
  for (let tries = 0; tries < 300 && !hasEnded(); tries++) {
    const port = existsSync(file) && readFileSync(file, "utf8").split("\n")[0];
    if (port) return port;
    await wait(100);
  }
  throw new Error(
    `Chrome didn't start${hasEnded() ? ": it ended" : " in 30 seconds"}. It said:\n${said() || "(nothing)"}`,
  );
}

async function tabAt(address: string): Promise<Tab> {
  const socket = new WebSocket(address);
  await new Promise((done, fail) => {
    socket.addEventListener("open", done);
    socket.addEventListener("error", fail);
  });
  const waiting = new Map<number, (message: string) => void>();
  socket.addEventListener("message", ({ data }) => {
    const { id } = JSON.parse(String(data));
    waiting.get(id)?.(String(data));
    waiting.delete(id);
  });
  let last = 0;
  return {
    send: (method, params = {}) =>
      new Promise((done, fail) => {
        const id = ++last;
        waiting.set(id, (message) => {
          const { result, error } = JSON.parse(message);
          if (error) fail(new Error(`${method}: ${error.message}`));
          else done(result);
        });
        socket.send(JSON.stringify({ id, method, params }));
      }),
  };
}

export async function startChrome(
  flags: readonly string[] = [],
): Promise<Chrome> {
  const profile = mkdtempSync(join(tmpdir(), "chrome-"));
  const child = spawn(
    chromePath(),
    [
      "--headless=new",
      "--remote-debugging-port=0",
      "--no-first-run",
      "--hide-scrollbars",
      `--user-data-dir=${profile}`,
      ...flags,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let said = "";
  child.stderr.setEncoding("utf8").on("data", (text: string) => {
    // Only what it says first may be needed; the rest is read and dropped.
    if (said.length < MAX_SAID) said += text;
  });
  let hasEnded = false;
  const ended = new Promise<void>((done) => {
    child.once("exit", () => {
      hasEnded = true;
      done();
    });
    child.once("error", (error) => {
      hasEnded = true;
      said += error.message;
      done();
    });
  });
  const kill = () => child.kill();
  // Whoever started it may end before stopping it.
  process.once("exit", kill);
  const stop = async () => {
    process.off("exit", kill);
    child.kill();
    await ended;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  };
  try {
    const port = await portOf(profile, {
      hasEnded: () => hasEnded,
      said: () => said,
    });
    const host = `127.0.0.1:${port}`;
    const list = await fetch(`http://${host}/json`);
    const tabs = (await list.json()) as {
      type: string;
      webSocketDebuggerUrl: string;
    }[];
    const tab = tabs.find(({ type }) => type === "page");
    if (tab === undefined) throw new Error("Chrome has no tab");
    const first = await tabAt(tab.webSocketDebuggerUrl);
    // Only the browser itself makes a context, not a tab.
    const version = await fetch(`http://${host}/json/version`);
    const { webSocketDebuggerUrl } = (await version.json()) as {
      webSocketDebuggerUrl: string;
    };
    const browser = await tabAt(webSocketDebuggerUrl);
    return {
      first,
      async newPerson() {
        const { browserContextId } = await browser.send<{
          browserContextId: string;
        }>("Target.createBrowserContext");
        const { targetId } = await browser.send<{ targetId: string }>(
          "Target.createTarget",
          { url: "about:blank", browserContextId },
        );
        return tabAt(`ws://${host}/devtools/page/${targetId}`);
      },
      stop,
    };
  } catch (thrown) {
    await stop();
    throw thrown;
  }
}
