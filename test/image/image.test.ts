// The built image, run as docs/container.md says to, against the seeded Actual:
// what only the image can get wrong. What the server answers, refuses
// and cleans up is tested in test/e2e/ without a container.

import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { COPY_PREFIX } from "../../src/actual/copies.js";
import { OAUTH_ENV } from "../../src/auth/oauth-mode.js";
import { ENV } from "../../src/config.js";
import { ENROLL_ENV } from "../../src/enrollment/variables.js";
import { connect, getAs, rawCall } from "../e2e/http.js";
import { leakedSecrets, logLines } from "../e2e/mcp.js";
import {
  checkOwnTokens,
  ownTokensWith,
  PAGE_SETTINGS,
} from "../e2e/own-tokens.js";
import { actualContainer } from "../harness/container.js";
import {
  type Container,
  copiesIn,
  docker,
  HARDENED,
  image,
  inspect,
  makePlace,
  type Place,
  READ_ONLY,
  serve,
  token,
  until,
} from "./docker.js";

const { userA, userB } = inject("e2e");
const actual = actualContainer();
const run = `abm-image-${randomBytes(4).toString("hex")}`;
const names = {
  server: `${run}-server`,
  stopped: `${run}-stopped`,
  page: `${run}-page`,
  ownTokens: `${run}-own-tokens`,
  passkeys: `${run}-passkeys`,
  volume: `${run}-data`,
};

let place: Place;
let options: readonly string[];
let server: Container;
let tokenA: string;
let tokenB: string;

beforeAll(async () => {
  place = await makePlace();
  options = [...HARDENED, ...READ_ONLY, ...place.mounts];
  tokenA = await token(
    options,
    "create",
    "user-a",
    "--name",
    "User A's laptop",
  );
  tokenB = await token(options, "create", "user-b");
  server = await serve(names.server, options);
});

afterAll(async () => {
  // Each may not be there, if a test failed before making it.
  await docker("rm", "-f", names.server).catch(() => undefined);
  await docker("rm", "-f", names.stopped).catch(() => undefined);
  await docker("rm", "-f", names.page).catch(() => undefined);
  await docker("rm", "-f", names.ownTokens).catch(() => undefined);
  await docker("rm", "-f", names.passkeys).catch(() => undefined);
  await docker("volume", "rm", names.volume).catch(() => undefined);
  await place?.remove();
});

/** Every open account of a person's budget; user A's wallet is closed. */
const openIds = (person: typeof userA) =>
  Object.entries(person.accountIds)
    .filter(([key]) => key !== "wallet")
    .map(([, id]) => id)
    .sort();

async function answeredIds(bearer: string): Promise<string[]> {
  const client = await connect(server.url, bearer);
  try {
    const result = await client.callTool({
      name: "list_accounts",
      arguments: {},
    });
    expect(result.isError).toBeFalsy();
    const { accounts } = result.structuredContent as unknown as {
      accounts: { id: string }[];
    };
    return accounts.map((account) => account.id).sort();
  } finally {
    await client.close();
  }
}

const statusWith = async (bearer: string) =>
  (await rawCall(server.url, { Authorization: `Bearer ${bearer}` })).status;

describe("the image", () => {
  it("runs as a numbered user that isn't root, and owns none of its code", async () => {
    expect(await inspect(image(), "{{.Config.User}}")).toBe("1000:1000");
    const { stdout } = await docker(
      ...["run", "--rm", "--entrypoint", "find", image()],
      ...["/app", "-writable", "-not", "-type", "l"],
    );
    expect(stdout).toBe("");
  });

  it("holds production dependencies and compiled code only", async () => {
    const { stdout } = await docker(
      ...["run", "--rm", "--entrypoint", "sh", image(), "-c"],
      // The direct dependencies are links; pnpm keeps the rest apart.
      "ls -A /app; echo --; find /app/dist -type f; echo --; cd /app/node_modules; find . -maxdepth 2 -type l | cut -c3- | LC_ALL=C sort",
    );
    const [app, dist, modules] = stdout
      .split("--\n")
      .map((part) => part.split("\n").filter((line) => line !== ""));
    expect(app).toEqual(["dist", "node_modules", "package.json"]);
    expect(dist).toContain("/app/dist/index.js");
    expect(
      dist?.filter((path) => !path.endsWith(".js") || path.includes(".test.")),
    ).toEqual([]);
    const { dependencies } = JSON.parse(
      await readFile(new URL("../../package.json", import.meta.url), "utf8"),
    ) as { dependencies: Record<string, string> };
    expect(modules).toEqual(Object.keys(dependencies).sort());
  });
});

describe("the system under it", () => {
  it("holds nothing of the repository outside /app", async () => {
    const { stdout } = await docker(
      ...["run", "--rm", "--user", "0", "--entrypoint", "sh", image(), "-c"],
      "find / -xdev -path /app -prune -o -type f \\( -name '*.ts' -o -name 'tsconfig*.json' -o -name 'pnpm-*.yaml' \\) -print",
    );
    expect(stdout).toBe("");
  });

  it("has no npm, and nothing that runs as its owner", async () => {
    const { stdout } = await docker(
      ...["run", "--rm", "--user", "0", "--entrypoint", "sh", image(), "-c"],
      // One name each: this shell prints only the first of several.
      "command -v npm; command -v npx; find / -xdev -type f -perm /6000",
    );
    expect(stdout).toBe("");
  });
});

describe("serving", () => {
  it("is asked for its health by the image's own check, and answers anyone", async () => {
    // `serve` waited for Docker to call it healthy.
    const answer = await fetch(`${server.origin}/health`);
    expect([answer.status, await answer.text()]).toEqual([
      200,
      '{"status":"ok"}',
    ]);
  });

  it("answers each token from its person's budget, and leaves no copy", async () => {
    expect(await answeredIds(tokenA)).toEqual(openIds(userA));
    expect(await answeredIds(tokenB)).toEqual(openIds(userB));
    await until("the copies are gone", async () => {
      return (await copiesIn(server.name)).length === 0;
    });
  });

  it("refuses a wrong token, and one revoked by a command run inside it", async () => {
    expect(await statusWith(`abm_${"x".repeat(43)}`)).toBe(401);
    const phone = await token(options, "create", "user-a", "--name", "phone");
    expect(await statusWith(phone)).toBe(200);
    const inside = (...args: string[]) =>
      docker("exec", server.name, "node", "dist/index.js", "token", ...args);
    const { stdout } = await inside("list");
    const id = stdout
      .split("\n")
      .find((line) => line.endsWith("\tphone"))
      ?.split("\t")[0];
    await inside("revoke", id ?? "");
    expect(await statusWith(phone)).toBe(401);
    expect(await statusWith(tokenA)).toBe(200);
  });

  it("has no token, key or password in its log", async () => {
    const log = await server.log();
    expect(logLines(log).some((line) => line.event === "tool")).toBe(true);
    const secrets = [tokenA, tokenB, userA.apiKey, userB.apiKey];
    expect(
      leakedSecrets(log, [...secrets, userB.encryptionPassword ?? "none"]),
    ).toEqual([]);
  });
});

describe("a new volume, as the image's own user", () => {
  it("lets the token command make the tokens file", async () => {
    // The people's names only: their secrets are another user's here.
    const people = Buffer.from(
      JSON.stringify({
        principals: [
          {
            id: "user-a",
            serverUrl: "https://actual.example.com",
            syncId: userA.syncId,
            apiKeyFile: "key",
          },
        ],
      }),
    ).toString("base64");
    const script = `echo ${people} | base64 -d > /tmp/p.json && ACTUAL_PRINCIPALS_FILE=/tmp/p.json node dist/index.js token create user-a && stat -c '%u %a' /data/tokens.json`;
    const { stdout } = await docker(
      ...["run", "--rm", "-v", `${names.volume}:/data`],
      ...["--entrypoint", "sh", image(), "-c", script],
    );
    expect(stdout.trim().split("\n")[1]).toBe("1000 600");
  });
});

/** `docker run` options: each setting, and the page's own. */
const withPage = (database: string, more: Record<string, string>) =>
  Object.entries({
    ...PAGE_SETTINGS,
    // The image names a file; empty, there is none.
    [ENV.principalsFile]: "",
    [ENROLL_ENV.database]: database,
    [ENROLL_ENV.keyFile]: "/config/secrets/sealing-key",
    ...more,
  }).flatMap(([name, value]) => ["-e", `${name}=${value}`]);

/** Made by the image's own command, and put where the settings say. */
async function newKey(command: string, file: string): Promise<string> {
  const { stdout } = await docker(
    ...["run", "--rm", image(), "enrollment", command],
  );
  await place.write(`secrets/${file}`, stdout);
  return stdout.trim();
}

describe("the page where people enroll", () => {
  it("is served, over a database only the server's user can read", async () => {
    // Nobody signs in here: test/e2e/page-*.test.ts do.
    const sealing = await newKey("new-key", "sealing-key");
    const settings = withPage("/data/people.sqlite", {
      [ENV.authMode]: "oidc",
    });
    const page = await serve(names.page, [...options, ...settings]);
    const start = await getAs(page.origin, "mcp.example.com", "/enroll");
    expect(start.status).toBe(200);
    expect(start.body).toContain("Sign in");
    const { stdout } = await docker(
      ...["exec", names.page, "stat", "-c", "%a", "/data/people.sqlite"],
    );
    expect(stdout.trim()).toBe("600");
    const inside = (...args: string[]) =>
      docker("exec", names.page, "node", "dist/index.js", ...args);
    await inside("enrollment", "backup", "/data/copy.sqlite");
    // Every line is JSON: `logLines` fails on Node's own warning.
    const log = await page.log();
    expect(logLines(log).some(({ event }) => event === "start")).toBe(true);
    expect(leakedSecrets(log, [sealing])).toEqual([]);
  });

  it("has the library that makes this server's own tokens, and what it needs", async () => {
    await newKey("new-key", "sealing-key");
    await newKey("new-signing-key", "signing-key");
    const settings = withPage(
      "/data/own-tokens.sqlite",
      ownTokensWith("/config/secrets/signing-key"),
    );
    const { origin, log } = await serve(names.ownTokens, [
      ...options,
      ...settings,
    ]);
    await checkOwnTokens(origin, log);
  });

  it("serves with passkeys and no provider, and makes the first admin's link", async () => {
    // The settings of docs/setup/passkeys.md, and no others.
    await newKey("new-key", "sealing-key");
    await newKey("new-signing-key", "signing-key");
    const settings = Object.entries({
      [ENV.httpAllowedHosts]: "mcp.example.com",
      ACTUAL_PUBLIC_URL: "https://mcp.example.com/mcp",
      [ENV.authMode]: "oauth",
      [OAUTH_ENV.signingKeyFile]: "/config/secrets/signing-key",
      [ENROLL_ENV.signIn]: "passkeys",
      [ENROLL_ENV.serverUrl]: "https://actual.example.com",
      [ENROLL_ENV.database]: "/data/passkeys.sqlite",
      [ENROLL_ENV.keyFile]: "/config/secrets/sealing-key",
      [ENV.principalsFile]: "",
    }).flatMap(([name, value]) => ["-e", `${name}=${value}`]);
    const { origin, log } = await serve(names.passkeys, [
      ...options,
      ...settings,
    ]);
    const start = await getAs(origin, "mcp.example.com", "/enroll");
    expect(start.status).toBe(200);
    expect(start.body).toContain("passkey");
    const { stdout } = await docker(
      ...["exec", names.passkeys, "node", "dist/index.js"],
      ...["enrollment", "admin-link"],
    );
    const [address, secret = ""] = stdout.trim().split("#");
    expect(address).toBe("https://mcp.example.com/enroll/join");
    expect(secret).not.toBe("");
    expect(leakedSecrets(await log(), [secret])).toEqual([]);
  });
});

describe("docker stop during a read", () => {
  it("ends at once with exit code 0, and leaves no copy behind", async () => {
    // On the container's own disk this time, so what is left would show.
    const stopping = await serve(names.stopped, [...HARDENED, ...place.mounts]);
    // Actual stops answering, so the read is under way until the stop.
    await docker("pause", actual);
    try {
      const call = rawCall(stopping.url, {
        Authorization: `Bearer ${tokenA}`,
      }).catch(() => undefined);
      await until("the read has a copy", async () => {
        return (await copiesIn(stopping.name)).length === 1;
      });
      const began = Date.now();
      await docker("stop", "--time", "30", stopping.name);
      // Docker kills it at 30 seconds, with 137.
      expect(Date.now() - began).toBeLessThan(10_000);
      expect(await inspect(stopping.name, "{{.State.ExitCode}}")).toBe("0");
      await call;
    } finally {
      await docker("unpause", actual);
    }
    const { stdout } = await docker("diff", stopping.name);
    expect(stdout).not.toContain(`/tmp/${COPY_PREFIX}`);
    expect(logLines(await stopping.log()).at(-1)).toMatchObject({
      event: "stop",
    });
  });
});
