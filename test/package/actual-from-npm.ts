// Actual's server from its own npm package, `@actual-app/sync-server`, at
// the version the other tests run in a container. GitHub's macOS runners
// can't run containers, and macOS is where most people install the package
// under test (decision 0032).
//
// Read in @actual-app/sync-server 26.12.0: `actual-server`
// (build/bin/actual-server.js) runs the migrations, then listens on
// ACTUAL_HOSTNAME and ACTUAL_PORT, and keeps everything in ACTUAL_DATA_DIR.
// Its native modules (better-sqlite3, bcrypt, argon2) ship their binaries.

import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  ACTUAL_SERVER_VERSION,
  type RunningActual,
} from "../harness/actual-server.js";
import { makeNpmPlace } from "./npm.js";

const STARTUP_MS = 60_000;

/** A port nothing listens on. Another program could take it before Actual does. */
async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("No free port");
  }
  server.close();
  await once(server, "close");
  return address.port;
}

async function answers(url: string): Promise<boolean> {
  try {
    return (await fetch(`${url}/health`)).ok;
  } catch {
    return false;
  }
}

async function ended(child: ChildProcess): Promise<void> {
  if (child.exitCode === null && child.signalCode === null) {
    await once(child, "exit");
  }
}

export async function startActualFromNpm(): Promise<RunningActual> {
  const place = makeNpmPlace("actual");
  let child: ChildProcess | undefined;
  const stop = async () => {
    if (child !== undefined) {
      child.kill("SIGKILL");
      await ended(child);
    }
    place.remove();
  };
  try {
    place.install(`@actual-app/sync-server@${ACTUAL_SERVER_VERSION}`);
    const data = join(place.dir, "data");
    mkdirSync(data);
    const port = await freePort();
    child = spawn(
      process.execPath,
      [join(place.dir, "node_modules/.bin/actual-server")],
      {
        cwd: place.dir,
        env: {
          ...place.env,
          NODE_ENV: "production",
          ACTUAL_DATA_DIR: data,
          ACTUAL_HOSTNAME: "127.0.0.1",
          ACTUAL_PORT: String(port),
        },
        stdio: "ignore",
      },
    );
    const url = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + STARTUP_MS;
    while (!(await answers(url))) {
      if (child.exitCode !== null) {
        throw new Error(`Actual's server exited with ${child.exitCode}`);
      }
      if (Date.now() > deadline) {
        throw new Error("Actual's server didn't answer in time");
      }
      await sleep(100);
    }
    return { url, containerId: undefined, stop };
  } catch (thrown) {
    await stop();
    throw thrown;
  }
}
