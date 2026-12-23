// `configure` and `launch` with fakes: the configuration is read once
// and the variables removed; a refusal (the configuration's, or a
// principal that matches no one) logs why, without a value, and makes no
// worker; a failed startup check logs why and serves nothing.

import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";
import { makeCopyDir } from "./actual/copies.js";
import {
  type ConfigFiles,
  ENV,
  type HttpConfig,
  ONE_PERSON_ID,
  type ServerConfig,
} from "./config.js";
import type { LogEntry } from "./log/index.js";
import {
  type ConfigureDeps,
  configure,
  createSweep,
  type LaunchDeps,
  type LaunchHttpDeps,
  launch,
  launchHttp,
} from "./main.js";
import type { PeopleList } from "./principals/directory.js";
import { createPrincipalPool, type PrincipalPool } from "./principals/pool.js";
import type { WorkerSource } from "./principals/worker-source.js";
import { type CheckFailure, FILE_HINTS, HINTS } from "./startup-check.js";
import { CHANGE_TOOLS, TOOLS } from "./tools/index.js";
import type { HttpDeps } from "./transport/http.js";
import type { createMcpServer } from "./transport/mcp-server.js";

const KEY = `actual_${"C".repeat(43)}`;

const notOpened = async () => {
  throw new Error("not opened in these tests");
};
const source: WorkerSource = {
  open: notOpened,
  openToEdit: notOpened,
  dispose: () => undefined,
  stop: async () => undefined,
};

/** The real pool over fake sources, counting those it made. */
function countingPool(people: PeopleList) {
  let made = 0;
  const pool = createPrincipalPool(people, () => {
    made += 1;
    return source;
  });
  return { pool, made: () => made };
}

const NO_FILES: ConfigFiles = {
  readText: () => {
    throw new Error("no file in this test");
  },
  isFile: () => false,
  realPath: (path) => path,
};

function configureDeps(
  env: Record<string, string | undefined>,
  files: ConfigFiles = NO_FILES,
) {
  const logged: LogEntry[] = [];
  let made = () => 0;
  let config: ServerConfig | undefined;
  const given: ConfigureDeps = {
    env,
    log: { write: (entry) => logged.push(entry) },
    files,
    openEnrolled: async () => {
      throw new Error("the page is off in this test");
    },
    createPool: (read, people) => {
      config = read;
      const fake = countingPool(people);
      made = fake.made;
      return fake.pool;
    },
  };
  return { given, logged, made: () => made(), config: () => config };
}

function launchDeps(failure: CheckFailure | null) {
  const logged: LogEntry[] = [];
  let served = 0;
  let checked = 0;
  let now = 0;
  const given: LaunchDeps = {
    log: { write: (entry) => logged.push(entry) },
    version: "0.0.0",
    serve: () => {
      served += 1;
      return { close: async () => undefined };
    },
    clock: () => now,
    now: () => new Date(2026, 11, 15),
    check: async (checking) => {
      expect(checking).toBe(source);
      checked += 1;
      now += 1234;
      return failure;
    },
  };
  return { given, logged, served: () => served, checked: () => checked };
}

const FULL = {
  [ENV.serverUrl]: "https://actual.example.test",
  [ENV.apiKey]: KEY,
  [ENV.syncId]: "00000000-0000-4000-8000-000000000000",
  [ENV.encryptionPassword]: "pw",
  HOME: "/home/test",
};

/** `configure`, when it must answer for stdio. */
async function configureStdio(given: ConfigureDeps) {
  const configured = await configure(given);
  if (configured?.transport !== "stdio") throw new Error("not over stdio");
  return configured;
}

describe("configure", () => {
  it("makes the one person's source and removes the variables it read", async () => {
    const env: Record<string, string | undefined> = { ...FULL };
    const { given, logged, made, config } = configureDeps(env);
    expect(await configure(given)).toMatchObject({
      served: { source, writes: false },
      principalId: ONE_PERSON_ID,
      checkTimeoutMs: 12_000,
      hints: HINTS,
    });
    expect(made()).toBe(1);
    expect(config()?.form).toBe("one person");
    expect(env).toEqual({ HOME: "/home/test" });
    expect(logged).toEqual([]);
  });

  it("refuses, names the variable, and still removes the rest", async () => {
    const env: Record<string, string | undefined> = { ...FULL };
    delete env[ENV.syncId];
    const { given, logged } = configureDeps(env);
    expect(await configure(given)).toBeNull();
    expect(env).toEqual({ HOME: "/home/test" });
    expect(logged).toEqual([
      expect.objectContaining({
        level: "error",
        event: "start",
        outcome: "failed",
        message: expect.stringMatching(
          new RegExp(`^${ENV.syncId} is not set\\.`),
        ),
      }),
    ]);
    expect(JSON.stringify(logged)).not.toContain(KEY);
  });

  it("warns about a variable it doesn't read, by name only, and still starts", async () => {
    const env: Record<string, string | undefined> = {
      ...FULL,
      ACTUAL_PASSWORD: "invented-server-password",
    };
    const { given, logged } = configureDeps(env);
    expect((await configureStdio(given)).served.source).toBe(source);
    expect(logged).toEqual([
      expect.objectContaining({
        level: "warn",
        event: "start",
        message: expect.stringContaining("ACTUAL_PASSWORD"),
      }),
    ]);
    expect(JSON.stringify(logged)).not.toContain("invented-server-password");
    expect(env).toEqual({ HOME: "/home/test" });
  });
});

describe("configure with a principals file", () => {
  const FILE = JSON.stringify({
    principals: [
      {
        id: "user-a",
        serverUrl: "https://actual.example.test",
        syncId: "sync-user-a",
        apiKeyFile: "/secrets/user-a",
      },
      {
        id: "user-b",
        serverUrl: "https://actual.example.test",
        syncId: "sync-user-b",
        apiKeyFile: "/secrets/user-b",
      },
    ],
  });
  const files: ConfigFiles = {
    readText: () => FILE,
    isFile: () => true,
    realPath: (path) => path,
  };

  it("serves the principal named, with the file's hints", async () => {
    const env = {
      [ENV.principalsFile]: "/etc/principals.json",
      [ENV.principal]: "user-b",
    };
    const { given, made } = configureDeps(env, files);
    const configured = await configureStdio(given);
    expect(configured.principalId).toBe("user-b");
    expect(configured.hints).toBe(FILE_HINTS);
    expect(made()).toBe(1);
    expect(env).toEqual({});
  });

  it("refuses a principal the file doesn't have, making no source", async () => {
    const env = {
      [ENV.principalsFile]: "/etc/principals.json",
      [ENV.principal]: "user-c",
    };
    const { given, logged, made } = configureDeps(env, files);
    expect(await configure(given)).toBeNull();
    expect(made()).toBe(0);
    expect(logged).toEqual([
      expect.objectContaining({
        outcome: "failed",
        message: `${ENV.principal} names no principal in ${ENV.principalsFile}.`,
      }),
    ]);
  });

  it("refuses the file and the one-person variables together", async () => {
    const env = {
      ...FULL,
      [ENV.principalsFile]: "/etc/principals.json",
      [ENV.principal]: "user-a",
    };
    const { given, logged, made } = configureDeps(env, files);
    expect(await configure(given)).toBeNull();
    expect(made()).toBe(0);
    expect(logged[0]?.message).toMatch(/are both set/);
    expect(JSON.stringify(logged)).not.toContain(KEY);
  });
});

describe("configure's startup check limit", () => {
  it("is read from the environment", async () => {
    const env = { ...FULL, [ENV.startTimeout]: "45" };
    const configured = await configureStdio(configureDeps(env).given);
    expect(configured.checkTimeoutMs).toBe(45_000);
  });

  it("refuses a malformed one, naming it", async () => {
    const env = { ...FULL, [ENV.startTimeout]: "soon" };
    const { given, logged } = configureDeps(env);
    expect(await configure(given)).toBeNull();
    expect(logged[0]?.message).toMatch(
      new RegExp(`^${ENV.startTimeout} is wrong\\.`),
    );
  });
});

describe("launch", () => {
  it("checks the budget first, then serves and logs the start", async () => {
    const { given, logged, served, checked } = launchDeps(null);
    expect(await launch({ source, writes: false }, given)).not.toBeNull();
    expect(checked()).toBe(1);
    expect(served()).toBe(1);
    expect(logged).toEqual([
      { level: "info", event: "start", outcome: "ok", durationMs: 1234 },
    ]);
  });

  it("serves nothing when the check fails, and logs its code and message", async () => {
    const failure: CheckFailure = {
      code: "auth-failed",
      message: "Actual refused the credential. Check ACTUAL_API_KEY.",
    };
    const { given, logged, served } = launchDeps(failure);
    expect(await launch({ source, writes: false }, given)).toBeNull();
    expect(served()).toBe(0);
    expect(logged).toEqual([
      {
        level: "error",
        event: "start",
        outcome: "failed",
        code: "auth-failed",
        durationMs: 1234,
        message: failure.message,
      },
    ]);
  });
});

describe("the tools served", () => {
  /** The names of the tools the server made has registered. */
  async function toolsWith(writes: boolean): Promise<string[]> {
    const { given } = launchDeps(null);
    let made: ReturnType<typeof createMcpServer> | undefined;
    await launch(
      { source, writes },
      {
        ...given,
        serve: (factory) => {
          made = factory() as ReturnType<typeof createMcpServer>;
          return { close: async () => undefined };
        },
      },
    );
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await made?.connect(serverSide);
    const client = new Client({ name: "test-client", version: "0.0.0" });
    await client.connect(clientSide);
    const { tools } = await client.listTools();
    await client.close();
    return tools.map(({ name }) => name);
  }

  const reads = TOOLS.map(({ name }) => name);

  it("only read, for someone whose writes are off", async () => {
    expect(await toolsWith(false)).toEqual(reads);
  });

  it("change the budget too, for someone whose writes are on", async () => {
    const names = await toolsWith(true);
    expect(names).toHaveLength(TOOLS.length + CHANGE_TOOLS.length);
    expect(names).toEqual(expect.arrayContaining(reads));
  });
});

describe("launchHttp", () => {
  const config: HttpConfig = {
    transport: "http",
    form: "principals file",
    map: { principals: [] },
    readTimeoutMs: 1000,
    port: 8080,
    address: "127.0.0.1",
    allowedHosts: ["mcp.example.com"],
    allowedOrigins: ["https://client.example"],
    auth: { mode: "tokens", tokensFile: "/tokens.json" },
    enrollment: null,
  };
  const pool: PrincipalPool = {
    sourceFor: () => ({ ok: false, reason: "unknown" }),
    drop: async () => undefined,
    stop: async () => undefined,
  };

  const publicDocuments = new Map([["/doc", {}]]);

  async function launched(
    serve: LaunchHttpDeps["serve"],
    more: Partial<LaunchHttpDeps["auth"]> = {},
  ) {
    const logged: LogEntry[] = [];
    const started = await launchHttp(
      { pool, config },
      {
        log: { write: (entry) => logged.push(entry) },
        version: "0.0.0",
        clock: () => 0,
        now: () => new Date(2026, 11, 15),
        auth: {
          authenticator: {
            authenticate: async () => ({
              kind: "person",
              principalId: "user-a",
            }),
          },
          publicDocuments,
          ...more,
        },
        serve,
      },
    );
    return { started, logged };
  }

  it("listens where configured, with the auth mode in front", async () => {
    const given: HttpDeps[] = [];
    const handle = { port: 8080, close: async () => undefined };
    const { started, logged } = await launched(async (deps) => {
      given.push(deps);
      return handle;
    });
    expect(started).toBe(handle);
    expect(given[0]).toMatchObject({
      port: 8080,
      address: "127.0.0.1",
      allowedHosts: ["mcp.example.com"],
      allowedOrigins: ["https://client.example"],
      publicDocuments,
    });
    expect(await given[0]?.access({})).toEqual({
      kind: "forbidden",
      code: "unknown-principal",
    });
    expect(logged).toEqual([{ level: "info", event: "start", outcome: "ok" }]);
  });

  it("serves at once, and warns later of what the auth mode found", async () => {
    let found: (warning: { code: string; message: string }) => void = () =>
      undefined;
    const { started, logged } = await launched(
      async () => ({ port: 8080, close: async () => undefined }),
      {
        warnAtStart: () =>
          new Promise((resolve) => {
            found = resolve;
          }),
      },
    );
    expect(started).not.toBeNull();
    expect(logged).toHaveLength(1);
    found({ code: "provider-unreachable", message: "Check it." });
    await new Promise(setImmediate);
    expect(logged[1]).toEqual({
      level: "warn",
      event: "start",
      code: "provider-unreachable",
      message: "Check it.",
    });
  });

  it("says nothing when the auth mode found nothing, and goes on when it fails", async () => {
    const serve = async () => ({ port: 8080, close: async () => undefined });
    const healthy = await launched(serve, { warnAtStart: async () => null });
    await new Promise(setImmediate);
    expect(healthy.logged).toHaveLength(1);
    const broken = await launched(serve, {
      warnAtStart: () => Promise.reject(new Error("a secret")),
    });
    await new Promise(setImmediate);
    expect(broken.logged[1]).toEqual({
      level: "warn",
      event: "start",
      message: "The auth mode's check at start didn't work.",
    });
  });

  it("logs why it can't listen, and serves nothing", async () => {
    const { started, logged } = await launched(() =>
      Promise.reject(new Error("EADDRINUSE 127.0.0.1:8080")),
    );
    expect(started).toBeNull();
    expect(logged).toEqual([
      expect.objectContaining({
        event: "start",
        outcome: "failed",
        code: "listen-failed",
        message: expect.stringContaining(ENV.httpPort),
      }),
    ]);
  });
});

describe("createSweep", () => {
  it("logs a copy that stays once, with a code and no path", () => {
    const root = mkdtempSync(join(tmpdir(), "main-test-"));
    const budget = join(makeCopyDir(root, 999_999_99), "Invented-Budget");
    mkdirSync(budget);
    writeFileSync(join(budget, "db.sqlite"), "copy");
    chmodSync(budget, 0o500);
    const logged: LogEntry[] = [];
    try {
      const sweep = createSweep(root, { write: (e) => logged.push(e) });
      expect(sweep()).toBe(0);
      expect(sweep()).toBe(0);
    } finally {
      chmodSync(budget, 0o700);
      rmSync(root, { recursive: true });
    }
    expect(logged).toEqual([
      {
        level: "error",
        event: "sweep",
        outcome: "failed",
        code: expect.stringMatching(/^E[A-Z]+$/),
        message: expect.any(String),
      },
    ]);
    expect(JSON.stringify(logged)).not.toMatch(/main-test-|Invented/);
  });

  it("logs each copy that stays, not only the first", () => {
    const root = mkdtempSync(join(tmpdir(), "main-test-"));
    const budgets = [999_999_98, 999_999_99].map((pid) => {
      const budget = join(makeCopyDir(root, pid), "Invented-Budget");
      mkdirSync(budget);
      writeFileSync(join(budget, "db.sqlite"), "copy");
      chmodSync(budget, 0o500);
      return budget;
    });
    const logged: LogEntry[] = [];
    try {
      const sweep = createSweep(root, { write: (e) => logged.push(e) });
      sweep();
      sweep();
    } finally {
      for (const budget of budgets) chmodSync(budget, 0o700);
      rmSync(root, { recursive: true });
    }
    expect(logged).toHaveLength(2);
    expect(
      logged.every((e) => e.event === "sweep" && e.outcome === "failed"),
    ).toBe(true);
  });
});
