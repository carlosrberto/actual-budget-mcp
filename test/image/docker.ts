// Runs the built image with the Docker CLI, as docs/container.md says to:
// User A's and user B's configuration in a folder, tokens made by the image's
// own `token` command, and the hardening that page recommends.
//
// The image under test is named by IMAGE. The container reaches Actual
// by its address on Docker's default bridge network, which both are on:
// the harness's forwarder listens on this machine only.

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { inject } from "vitest";
import { COPY_PREFIX } from "../../src/actual/copies.js";
import { actualContainer } from "../harness/container.js";

const run = promisify(execFile);

export function image(): string {
  const name = process.env.IMAGE;
  if (!name) throw new Error("Set IMAGE to the image to test");
  return name;
}

export interface Output {
  readonly stdout: string;
  readonly stderr: string;
}

export function docker(...args: string[]): Promise<Output> {
  return run("docker", args);
}

export async function inspect(name: string, format: string): Promise<string> {
  return (await docker("inspect", "--format", format, name)).stdout.trim();
}

/** Asks until `done` holds; fails with `what` after `ms`. */
export async function until(
  what: string,
  done: () => Promise<boolean>,
  ms = 30_000,
): Promise<void> {
  const deadline = Date.now() + ms;
  while (!(await done())) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${what}`);
    await sleep(100);
  }
}

export interface Place {
  /** `docker run` options: the two mounts. */
  readonly mounts: readonly string[];
  /** Writes a file of the configuration folder, for this user alone. */
  write(name: string, text: string): Promise<void>;
  /** Removes both folders, keys included. */
  remove(): Promise<void>;
}

/** The configuration folder and an empty data folder, this user's alone. */
export async function makePlace(): Promise<Place> {
  const { userA, userB } = inject("e2e");
  const address = await inspect(
    actualContainer(),
    "{{.NetworkSettings.Networks.bridge.IPAddress}}",
  );
  const dir = await mkdtemp(join(tmpdir(), "e2e-image-"));
  const config = join(dir, "config");
  const data = join(dir, "data");
  await mkdir(join(config, "secrets"), { recursive: true, mode: 0o700 });
  await mkdir(data, { mode: 0o700 });
  const write = (name: string, text: string) =>
    writeFile(join(config, name), text, { mode: 0o600 });
  await write("secrets/user-a-actual-key", userA.apiKey);
  await write("secrets/user-b-actual-key", userB.apiKey);
  await write("secrets/user-b-encryption", userB.encryptionPassword ?? "");
  const entry = (id: string, syncId: string) => ({
    id,
    serverUrl: `http://${address}:5006`,
    syncId,
    apiKeyFile: `secrets/${id}-actual-key`,
  });
  await write(
    "principals.json",
    JSON.stringify({
      principals: [
        entry("user-a", userA.syncId),
        {
          ...entry("user-b", userB.syncId),
          encryptionPasswordFile: "secrets/user-b-encryption",
        },
      ],
    }),
  );
  return {
    write,
    mounts: ["-v", `${config}:/config:ro`, "-v", `${data}:/data`],
    remove: () => rm(dir, { recursive: true, force: true }),
  };
}

/** The user the files belong to, no capabilities and no way to get any. */
export const HARDENED: readonly string[] = [
  "--user",
  `${process.getuid?.()}:${process.getgid?.()}`,
  "--cap-drop=ALL",
  "--security-opt=no-new-privileges",
];

/** Nothing written to disk but the tokens file: copies are in memory. */
export const READ_ONLY: readonly string[] = ["--read-only", "--tmpfs=/tmp"];

/** Runs the `token` command in a container of its own; returns its stdout. */
export async function token(
  options: readonly string[],
  ...args: string[]
): Promise<string> {
  const { stdout } = await docker(
    ...["run", "--rm", ...options, image(), "token", ...args],
  );
  return stdout.trim();
}

export interface Container {
  readonly name: string;
  readonly url: string;
  readonly origin: string;
  log(): Promise<string>;
}

/** One GET, for a name that isn't where the container is. */
export function getAs(
  origin: string,
  host: string,
  path: string,
): Promise<{ status: number | undefined; body: string }> {
  return new Promise((resolve, reject) => {
    get(`${origin}${path}`, { headers: { host } }, (answer) => {
      let body = "";
      answer.setEncoding("utf8");
      answer.on("data", (chunk: string) => {
        body += chunk;
      });
      answer.on("end", () => resolve({ status: answer.statusCode, body }));
    }).on("error", reject);
  });
}

/** Starts the server and waits until its own health check passes. */
export async function serve(
  name: string,
  options: readonly string[],
): Promise<Container> {
  await docker(
    ...["run", "-d", "--name", name, "-p", "127.0.0.1::8080"],
    // Checked each second while starting, instead of every five.
    ...["--health-start-interval=1s", ...options, image()],
  );
  await until(`${name} healthy`, async () => {
    const state = await inspect(
      name,
      "{{.State.Status}} {{.State.Health.Status}}",
    );
    if (state.startsWith("exited")) {
      const { stderr } = await docker("logs", name);
      throw new Error(`The container exited at start. Its log:\n${stderr}`);
    }
    return state === "running healthy";
  });
  const published = (await docker("port", name, "8080")).stdout.trim();
  const origin = `http://${published}`;
  return {
    name,
    origin,
    url: `${origin}/mcp`,
    log: async () => {
      const { stdout, stderr } = await docker("logs", name);
      return stdout + stderr;
    },
  };
}

/** The budget copies in a running container's /tmp. */
export async function copiesIn(name: string): Promise<string[]> {
  const { stdout } = await docker("exec", name, "ls", "/tmp");
  return stdout.split("\n").filter((entry) => entry.startsWith(COPY_PREFIX));
}
