// The packed npm package, installed as a user would, against the seeded
// Actual: what only the package can get wrong. What the server answers and
// refuses is tested in test/e2e/ from the same source.

import { execFile, execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import { context } from "../e2e/helpers.js";
import {
  envFor,
  leakedSecrets,
  logLines,
  type RunningServer,
  startServer,
} from "../e2e/mcp.js";
import { USER_A_EXPECTED } from "../seed/budgets.js";
import { makeNpmPlace, NODE_DIR, type NpmPlace, PATH } from "./npm.js";
import { type Manifest, type Registry, startRegistry } from "./registry.js";
import { tarball } from "./tarball.js";

const { userA, serverEntry: command } = context();

const repository = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as { version: string; dependencies: Record<string, string> };

const packed = JSON.parse(
  execFileSync("tar", ["-xOzf", tarball(), "package/package.json"], {
    encoding: "utf8",
  }),
) as Manifest & { scripts?: Record<string, string> };

/** The files in the tarball: each one's mode, as `ls -l` has it, by path. */
function packedFiles(): Map<string, string> {
  const listed = execFileSync("tar", ["-tvzf", tarball()], {
    encoding: "utf8",
  });
  return new Map(
    listed
      .trimEnd()
      .split("\n")
      .map((line) => {
        const [mode = ""] = line.split(" ");
        return [line.slice(line.indexOf(" package/") + 9), mode] as const;
      }),
  );
}

describe("the tarball", () => {
  it("has the compiled server and the pages npm shows, nothing else", () => {
    const paths = [...packedFiles().keys()];
    const outside = paths.filter((path) => !path.startsWith("dist/")).sort();
    expect(outside).toEqual([
      "CHANGELOG.md",
      "LICENSE",
      "README.md",
      "package.json",
    ]);
    const compiled = paths.filter((path) => path.startsWith("dist/"));
    expect(compiled).toContain("dist/index.js");
    expect(compiled).toContain("dist/worker.js");
    expect(
      compiled.filter(
        (path) =>
          !path.endsWith(".js") ||
          path.includes(".test.") ||
          path.startsWith("dist/testing/"),
      ),
    ).toEqual([]);
  });

  it("has a command that can be run", () => {
    expect(packedFiles().get("dist/index.js")).toBe("-rwxr-xr-x");
  });

  it("says what npm checks and shows", () => {
    expect(packed).toMatchObject({
      name: "@carlosrberto/actual-budget-mcp",
      version: repository.version,
      bin: { "actual-budget-mcp": "dist/index.js" },
      // npm compares it with the repository that signed the provenance.
      repository: {
        url: "git+https://github.com/carlosrberto/actual-budget-mcp.git",
      },
      publishConfig: { access: "public" },
      dependencies: repository.dependencies,
    });
    expect(packed).not.toHaveProperty("private");
    // Nothing of ours runs when someone installs it.
    for (const script of ["preinstall", "install", "postinstall", "prepare"]) {
      expect(packed.scripts ?? {}).not.toHaveProperty(script);
    }
  });
});

/** Every open account's balance: user A's wallet is closed. */
const expected = USER_A_EXPECTED.accounts
  .filter(({ closed }) => !closed)
  .map(({ name, balance }) => ({ name, cents: balance }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** Asks for the accounts, then ends the server as a client does. */
async function checkServes(server: RunningServer): Promise<void> {
  try {
    const result = await server.client.callTool({
      name: "list_accounts",
      arguments: {},
    });
    expect(result.isError).toBeFalsy();
    const { accounts } = result.structuredContent as unknown as {
      accounts: { name: string; balance: { cents: number } }[];
    };
    expect(
      accounts
        .map(({ name, balance }) => ({ name, cents: balance.cents }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    ).toEqual(expected);
    expect(server.client.getServerVersion()?.version).toBe(repository.version);
  } finally {
    await server.close();
  }
  expect(await server.exited).toBe(0);
  expect(server.stdoutProblems()).toEqual([]);
  // Every line is JSON: `logLines` fails on a warning of npm's or Node's.
  expect(logLines(server.stderr()).some(({ event }) => event === "tool")).toBe(
    true,
  );
  expect(leakedSecrets(server.stderr(), [userA.apiKey])).toEqual([]);
}

describe("installed with npm", () => {
  it("serves over stdio by its command, with nothing but MCP on stdout", async () => {
    // By itself, not as an argument to Node: its first line finds Node.
    await checkServes(
      await startServer(
        { ...envFor(userA), PATH },
        {
          run: { command: [command], cwd: tmpdir() },
        },
      ),
    );
  });

  it("has the other commands: `health` says there is nothing to ask", () => {
    const { status, stdout, stderr } = spawnSync(command, ["health"], {
      env: { PATH },
      encoding: "utf8",
    });
    expect([status, stdout]).toEqual([1, ""]);
    expect(stderr).toContain(`${ENV.httpPort} is not set`);
  });

  it("has `setup`, with the library that asks, and asks only in a terminal", () => {
    const { status, stdout, stderr } = spawnSync(command, ["setup"], {
      env: { PATH, HOME: tmpdir() },
      encoding: "utf8",
    });
    expect([status, stdout]).toEqual([1, ""]);
    expect(stderr).toContain("it needs a terminal");
  });

  it("refuses another Node, saying why, before anything loads", () => {
    // Node 24.14 as the version check sees it; the real one runs.
    // No double quotes, which NODE_OPTIONS would take for its own.
    const pretend =
      "data:text/javascript,Object.defineProperty(process.versions,'node',{value:'24.14.0'})";
    const { status, stdout, stderr } = spawnSync(command, [], {
      env: { PATH, NODE_OPTIONS: `--import=${pretend}` },
      encoding: "utf8",
    });
    expect([status, stdout]).toEqual([1, ""]);
    expect(stderr).toMatch(
      /^actual-budget-mcp needs Node \^26\.0\.0; this is Node 24\.14\.0\./,
    );
  });
});

// The Node most people without 26 have parses and runs it, if only to refuse.
// OLDER_NODE is that Node's path; CI must have one, a laptop may not.
describe.skipIf(!process.env.OLDER_NODE && !process.env.CI)(
  "installed with npm, on a real older Node",
  () => {
    it("refuses, saying why and where to read more", () => {
      const older = process.env.OLDER_NODE ?? "";
      const version = execFileSync(older, ["--version"], { encoding: "utf8" });
      expect(Number.parseInt(version.slice(1), 10)).toBeLessThan(26);
      // By its first line, which takes the first Node in PATH.
      const { status, stdout, stderr } = spawnSync(command, [], {
        env: { PATH: `${dirname(older)}:/usr/bin:/bin` },
        encoding: "utf8",
      });
      expect([status, stdout]).toEqual([1, ""]);
      expect(stderr).toContain(`this is Node ${version.slice(1).trim()}.`);
      expect(stderr).toContain("docs/install.md");
    });
  },
);

describe("run with npx, by its name", () => {
  const npx = join(NODE_DIR, "npx");
  const [major, minor] = repository.version.split(".");
  // As the docs have it: the newest of a minor version.
  const spec = `${packed.name}@${major}.${minor}`;
  let registry: Registry;
  let place: NpmPlace;

  beforeAll(async () => {
    registry = await startRegistry(tarball(), packed);
    place = makeNpmPlace("npx", registry.config);
  });
  afterAll(async () => {
    place?.remove();
    await registry?.stop();
  });

  it("is installed ahead by the command the docs give, which prints Node's version", async () => {
    // Not execFileSync, which would stop the registry answering.
    const { stdout } = await promisify(execFile)(
      npx,
      ["-y", "-p", spec, "node", "--version"],
      { cwd: place.dir, env: place.env },
    );
    expect(stdout.trim()).toBe(process.version);
  });

  it("then serves over stdio, with nothing but MCP on stdout", async () => {
    // Offline, to show that the command before did install it. And not in
    // this repository's folder, where npx takes the name for the project's
    // own command, which isn't installed there.
    const env = { ...place.env, npm_config_offline: "true" };
    await checkServes(
      await startServer(
        { ...env, ...envFor(userA) },
        { run: { command: [npx, "-y", spec], cwd: place.dir } },
      ),
    );
  });
});
