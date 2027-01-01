// Wires the server: configuration from the environment, the principal map
// (and, when people may enroll themselves, their database), a worker
// process per read (decisions 0007 and 0010), the tools, the log on
// stderr, and one of two transports: stdio, for one person, whose budget
// is first checked to open; or HTTP, for everyone an auth mode recognises
// (decisions 0011, 0012 and 0016), where one person's broken entry must not
// stop the others, so no budget is opened at start.
// `configure`, `launch` and `launchHttp` do the wiring from what they
// are given, so a test hands in fakes; `main` gives them the real
// things and owns the process: the startup sweep of stale budget
// copies, the exit handlers and the exits.
//
// This process never loads Actual's library: only a worker does
// (src/worker.ts), and process-boundary.test.ts walks the imports here
// to keep it so.

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { performance } from "node:perf_hooks";
import { sweepStaleCopies } from "./actual/copies.js";
import { dayOf } from "./actual/days.js";
import { ActualError } from "./actual/errors.js";
import type { BudgetSource } from "./actual/types.js";
import { claimName } from "./auth/claim.js";
import { createAuth, providerOf } from "./auth/modes.js";
import type { HttpAuth } from "./auth/types.js";
import {
  ConfigError,
  type ConfigFiles,
  ENV,
  forgetEnv,
  type HttpConfig,
  type ServerConfig,
  serverConfigFromEnv,
  unreadVariables,
} from "./config.js";
import { CONFIG_FILES } from "./config-files.js";
import { addressesOf, takes } from "./connections/addresses.js";
import { connectionDaysOf } from "./connections/terms.js";
import type { EnrollConfig } from "./enrollment/config.js";
import { askAt, linksOf } from "./enrollment/links.js";
import type { Enrolled, SignedInAuth } from "./enrollment/open.js";
import type { PageApps } from "./enrollment/page-apps.js";
import { createAccess } from "./http-access.js";
import { createDeferredSink } from "./log/deferred.js";
import {
  type Log,
  type LogEntry,
  lineOf,
  streamLog,
  withBudget,
  withPrincipal,
} from "./log/index.js";
import { nonBlockingStderr, syncStderr } from "./log/stderr.js";
import {
  type BudgetChecks,
  createBudgetChecks,
} from "./principals/budget-checks.js";
import {
  createDirectory,
  fileList,
  type PeopleList,
} from "./principals/directory.js";
import { forkWorker } from "./principals/fork.js";
import type { PrincipalMap } from "./principals/map.js";
import {
  createPrincipalPool,
  type PrincipalPool,
  type ServedBudget,
} from "./principals/pool.js";
import { createTurns } from "./principals/turns.js";
import {
  createWorkerSource,
  DEFAULT_MAX_WAITING,
} from "./principals/worker-source.js";
import { checkBudgets, type Hints, hintsFor } from "./startup-check.js";
import {
  type BudgetAccess,
  budgetAccess,
  createUsedKeys,
  editAccess,
  type Tool,
  type ToolContext,
  toolsFor,
  toolsOfSeveral,
  type UsedKeys,
} from "./tools/index.js";
import type { HandedOver } from "./transport/handed-over.js";
import { createHttpHandler, serveOverHttp } from "./transport/http.js";
import { createMcpServer } from "./transport/mcp-server.js";
import type { Pages } from "./transport/pages.js";
import { serveOverStdio } from "./transport/stdio.js";

const NAME = "actual-budget-mcp";

/** The worker's entry, next to this file in src/ and dist/. */
const WORKER_ENTRY = new URL("./worker.js", import.meta.url);

/** The longest a stop waits for the workers before exiting anyway. */
const STOP_DEADLINE_MS = 5000;

export interface ConfigureDeps {
  /** Read once, then the variables read are removed from it. */
  readonly env: Record<string, string | undefined>;
  readonly log: Log;
  readonly files: ConfigFiles;
  /** Makes the pool over the people; no worker starts until a source opens. */
  readonly createPool: (
    config: ServerConfig,
    people: PeopleList,
  ) => PrincipalPool;
  /**
   * Opens the people who enrolled themselves, when the page is on; rejects
   * with a ConfigError when they can't be served.
   */
  readonly openEnrolled: (
    config: EnrollConfig,
    auth: SignedInAuth,
    file: PrincipalMap,
  ) => Promise<Enrolled>;
}

/** Over HTTP: the pool, and what to serve it with. */
export interface HttpConfigured {
  readonly transport: "http";
  /** Everyone who may be served, whichever list they are in. */
  readonly people: PeopleList;
  /** Those who enrolled themselves; null with the page off. */
  readonly enrolled: Enrolled | null;
  readonly pool: PrincipalPool;
  readonly config: HttpConfig;
}

/** One person's budgets, each with whether they may change it (decision 0019). */
export type Served = readonly ServedBudget[];

/** Over stdio: the pool, the served principal's sources, and the check's settings. */
export interface StdioConfigured {
  readonly transport: "stdio";
  readonly pool: PrincipalPool;
  readonly principalId: string;
  readonly served: Served;
  readonly checkTimeoutMs: number;
  readonly hints: Hints;
}

/** Over stdio, where the people are the configuration's own. */
const REFUSED: Readonly<Record<string, string>> = {
  "budgets-unclear": `The budgets of ${ENV.principal}'s entry in ${ENV.principalsFile} can't be told apart.`,
  unknown: `${ENV.principal} names no principal in ${ENV.principalsFile}.`,
  ambiguous: `${ENV.principal} matches more than one principal; each id must be unique.`,
};

/**
 * Reads the configuration, makes the pool and, over stdio, finds the
 * served principal's sources; or logs why not and returns null. Touches
 * no network and starts no worker.
 */
export async function configure(
  deps: ConfigureDeps,
): Promise<StdioConfigured | HttpConfigured | null> {
  const { log } = deps;
  for (const message of unreadVariables(deps.env)) {
    log.write({ level: "warn", event: "start", message });
  }
  const failed = (message: string) => {
    log.write({ level: "error", event: "start", outcome: "failed", message });
    return null;
  };
  let config: ServerConfig;
  let enrolled: Enrolled | null;
  try {
    config = readConfig(deps);
    enrolled = await openPage(config, deps);
  } catch (thrown) {
    // Both carry fixed messages that name no value.
    return failed(
      thrown instanceof ConfigError || thrown instanceof ActualError
        ? thrown.message
        : "The configuration could not be read.",
    );
  }
  const people = createDirectory([
    fileList(config.map, identityIn(config)),
    ...(enrolled === null ? [] : [enrolled.list]),
  ]);
  const pool = deps.createPool(config, people);
  if (config.transport === "http") {
    return { transport: "http", people, enrolled, pool, config };
  }
  const answer = pool.sourcesFor(config.principalId);
  if (!answer.ok) {
    const why = "code" in answer ? answer.code : answer.reason;
    return failed(REFUSED[why] ?? "The person can't be served.");
  }
  return {
    transport: "stdio",
    pool,
    principalId: answer.person.id,
    served: answer.budgets,
    checkTimeoutMs: config.checkTimeoutMs,
    hints: hintsFor(config.form),
  };
}

/** What an identity in the principals file is of: none without a provider. */
function identityIn(config: ServerConfig) {
  const provider = config.transport === "http" ? providerOf(config.auth) : null;
  return provider === null
    ? undefined
    : { issuer: provider.issuer, claim: claimName(provider.claim) };
}

/** Read once: then the variables are gone, whatever they said. */
function readConfig({ env, files }: ConfigureDeps): ServerConfig {
  try {
    return serverConfigFromEnv(env, files);
  } finally {
    forgetEnv(env);
  }
}

async function openPage(
  config: ServerConfig,
  { openEnrolled }: ConfigureDeps,
): Promise<Enrolled | null> {
  if (config.transport !== "http" || config.enrollment === null) return null;
  const { auth, enrollment, map } = config;
  // The configuration refuses the page with it.
  if (auth.mode === "tokens") throw new Error("the page needs a sign-in");
  return openEnrolled(enrollment, auth, map);
}

/** Whether someone signs in to this server itself; undefined if nobody does. */
const hasAccountIn = (enrolled: Enrolled | null) => {
  const passkeys = enrolled?.passkeys ?? null;
  return passkeys === null
    ? undefined
    : (id: string) => passkeys.accounts.byId(id) !== null;
};

export interface LaunchDeps {
  readonly log: Log;
  readonly version: string;
  readonly serve: typeof serveOverStdio;
  readonly clock: () => number;
  /** The time it is, for the tools' "today". */
  readonly now: () => Date;
  /** The startup check: `checkBudgets` with the configured limit in production. */
  readonly check: (
    sources: readonly BudgetSource[],
  ) => ReturnType<typeof checkBudgets>;
}

export interface Started {
  close(): Promise<void>;
}

/**
 * Checks that every budget opens, then serves; or logs why not and
 * returns null, having served nothing.
 */
export async function launch(
  served: Served,
  deps: LaunchDeps,
): Promise<Started | null> {
  const { log } = deps;
  const began = deps.clock();
  const failure = await deps.check(served.map(({ source }) => source));
  const durationMs = Math.round(deps.clock() - began);
  if (failure !== null) {
    const budget = served[failure.index]?.budget.id;
    log.write({
      level: "error",
      event: "start",
      outcome: "failed",
      code: failure.code,
      ...(budget === undefined ? {} : { budget }),
      durationMs,
      message: failure.message,
    });
    return null;
  }
  const handle = deps.serve(serverFactory(served, createUsedKeys(), deps), log);
  log.write({ level: "info", event: "start", outcome: "ok", durationMs });
  return { close: () => handle.close() };
}

type FactoryDeps = Pick<LaunchDeps, "log" | "version" | "clock" | "now">;

/** What a tool of someone with several budgets has before it names one. */
const NO_BUDGET: BudgetAccess = {
  read: () => Promise.reject(new Error("no budget was named")),
};

/** One budget's tools, which reach it and no other. */
function toolsOver(
  { budget, source }: ServedBudget,
  { log, now }: FactoryDeps,
): { readonly tools: readonly Tool[]; readonly context: ToolContext } {
  return {
    context: {
      budget: budgetAccess(source),
      today: () => dayOf(now()),
    },
    tools: toolsFor(
      budget.writes
        ? { budget: editAccess(source), log: withBudget(log, budget.id) }
        : null,
    ),
  };
}

/**
 * One budget's tools, each request key they add with kept as the tools of
 * several keep it (decision 0042). So someone who gets a second budget while
 * the server runs has the keys they used in the first: a call repeated with
 * one, in the other budget, is refused there.
 */
export function keysKept(
  tools: readonly Tool[],
  keys: UsedKeys,
  budgetId: string,
): readonly Tool[] {
  return tools.map((tool) => {
    const { repeat } = tool;
    if (repeat?.by !== "request-key") return tool;
    return {
      ...tool,
      run: (input, context) =>
        keys.use(repeat.key(input), budgetId, () => tool.run(input, context)),
    };
  });
}

/**
 * Makes MCP servers whose tools reach one person's budgets, and no other.
 * With one budget the tools are its own; with several, each tool also takes
 * the name of one (decision 0036). Exported for its tests.
 */
export function serverFactory(
  served: Served,
  keys: UsedKeys,
  deps: FactoryDeps,
) {
  const each = served.map((one) => ({ ...one, ...toolsOver(one, deps) }));
  const [first, ...others] = each;
  const { tools, context } =
    first !== undefined && others.length === 0
      ? { ...first, tools: keysKept(first.tools, keys, first.budget.id) }
      : {
          tools: toolsOfSeveral(
            each.map(({ budget: { id, name, writes }, tools, context }) => {
              // The pool gives none like this (`budgetsProblem`).
              if (name === null) throw new Error("a budget has no name");
              return { id, name, writes, tools, context };
            }),
            keys,
          ),
          context: { budget: NO_BUDGET, today: () => dayOf(deps.now()) },
        };
  // With several, each tool says which one a call is about.
  const log =
    first !== undefined && others.length === 0
      ? withBudget(deps.log, first.budget.id)
      : deps.log;
  return () =>
    createMcpServer({
      name: NAME,
      version: deps.version,
      tools,
      context,
      log,
      clock: deps.clock,
    });
}

export interface LaunchHttpDeps {
  readonly log: Log;
  readonly version: string;
  readonly clock: () => number;
  readonly now: () => Date;
  readonly auth: HttpAuth;
  /** Where people enroll themselves, when that is on. */
  readonly pages?: Pages | undefined;
  /** What makes this server's own tokens, in the mode that has them. */
  readonly handedOver?: HandedOver | undefined;
  readonly serve: typeof serveOverHttp;
}

/** Listens for everyone's requests; or logs why it can't and returns null. */
export async function launchHttp(
  { pool, config }: Pick<HttpConfigured, "pool" | "config">,
  deps: LaunchHttpDeps,
): Promise<Started | null> {
  const { log } = deps;
  // For as long as the server runs, not the handler: a person whose budgets
  // change gets another one, and a key used before stays used.
  const usedKeys = new Map<string, UsedKeys>();
  const keysOf = (personId: string): UsedKeys => {
    const keys = usedKeys.get(personId) ?? createUsedKeys();
    usedKeys.set(personId, keys);
    return keys;
  };
  const access = createAccess({
    authenticator: deps.auth.authenticator,
    pool,
    makeHandler: (id, budgets) => {
      const named = withPrincipal(log, id);
      return createHttpHandler(
        serverFactory(budgets, keysOf(id), { ...deps, log: named }),
        named,
      );
    },
  });
  try {
    const { port, address, allowedHosts, allowedOrigins } = config;
    const handle = await deps.serve({
      port,
      address,
      allowedHosts,
      allowedOrigins,
      access,
      publicDocuments: deps.auth.publicDocuments,
      ...(deps.pages === undefined ? {} : { pages: deps.pages }),
      ...(deps.handedOver === undefined ? {} : { handedOver: deps.handedOver }),
      log,
    });
    log.write({ level: "info", event: "start", outcome: "ok" });
    // Not waited for: it serves whether or not someone else answers.
    deps.auth
      .warnAtStart?.()
      .then((warning) => {
        if (warning === null) return;
        log.write({ level: "warn", event: "start", ...warning });
      })
      // It shouldn't reject; if it does, that mustn't stop the server.
      .catch(() =>
        log.write({
          level: "warn",
          event: "start",
          message: "The auth mode's check at start didn't work.",
        }),
      );
    return handle;
  } catch {
    log.write({
      level: "error",
      event: "start",
      outcome: "failed",
      code: "listen-failed",
      message: `The server can't listen there: check that nothing else uses ${ENV.httpPort}, and that ${ENV.httpAddress} is an address of this machine.`,
    });
    return null;
  }
}

function packageVersion(): string {
  // ../package.json from both src/ and dist/.
  const manifest = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as { version?: unknown };
  return typeof manifest.version === "string" ? manifest.version : "0.0.0";
}

/**
 * The log once serving, and its last flush. Over stdio every line is
 * written synchronously; over HTTP, where anyone can cause one, none
 * waits (log/deferred.ts).
 */
function servingLog(transport: ServerConfig["transport"], startLog: Log) {
  if (transport === "stdio") return { log: startLog, flush: () => undefined };
  const sink = createDeferredSink({
    fd: nonBlockingStderr(),
    droppedLine: (count) =>
      lineOf({
        level: "warn",
        event: "log",
        count,
        message: "Dropped log lines that nothing was reading.",
      }),
  });
  return { log: streamLog(sink), flush: () => sink.flush() };
}

/** The page where people enroll themselves; undefined when it is off. */
async function pagesOf(
  { enrolled, config, pool }: HttpConfigured,
  deps: {
    readonly version: string;
    readonly checks: BudgetChecks;
    readonly apps: PageApps | null;
    readonly log: Log;
  },
): Promise<Pages | undefined> {
  const { enrollment } = config;
  const provider = providerOf(config.auth);
  if (enrolled === null || enrollment === null) return undefined;
  const common = {
    ...deps,
    browserUrl: config.auth.mode === "oauth" ? config.auth.browserUrl : null,
    people: enrolled.people,
    file: fileList(config.map, identityIn(config)),
    fileIds: config.map.principals.map(({ id }) => id),
    drop: pool.drop,
    refresh: pool.refresh,
    random: randomBytes,
    now: () => new Date(),
  };
  const { fetch } = globalThis;
  const { passkeys, provider: settings } = enrollment;
  const withProvider =
    provider === null || settings === null ? null : { provider, settings };
  if (passkeys === null) {
    if (withProvider === null) throw new Error("the page needs a provider");
    const { startPage } = await import("./enrollment/start-page.js");
    return startPage(
      { ...enrollment, provider: withProvider.settings },
      withProvider.provider,
      { ...common, fetch },
    );
  }
  // The configuration has no such page in any other mode.
  if (enrolled.passkeys === null || config.auth.mode !== "oauth") {
    throw new Error("the page needs accounts");
  }
  const { publicUrl } = config.auth;
  const withAccounts = { ...common, publicUrl, kept: enrolled.passkeys };
  if (withProvider === null) {
    const { startPasskeysPage } = await import(
      "./enrollment/start-passkeys-page.js"
    );
    return startPasskeysPage({ ...enrollment, passkeys }, withAccounts);
  }
  const { startBothPage } = await import("./enrollment/start-both-page.js");
  return startBothPage(
    { ...enrollment, passkeys, provider: withProvider.settings },
    withProvider.provider,
    { ...withAccounts, fetch },
  );
}

/** What makes this server's own tokens; null in a mode that has none. */
async function tokenMakerOf(
  { enrolled, config, people }: HttpConfigured,
  { version, log }: { readonly version: string; readonly log: Log },
): Promise<{
  readonly handedOver: HandedOver;
  readonly apps: PageApps;
} | null> {
  const { auth } = config;
  if (auth.mode !== "oauth") return null;
  const kept = enrolled?.kept ?? null;
  // The configuration refuses the mode without the page.
  if (kept === null) throw new Error("the oauth mode needs the database");
  // Only now: it loads oidc-provider.
  const { startAuthorizationServer } = await import("./connections/start.js");
  const { keepTidy } = await import("./connections/kept.js");
  const { refusalOnTheWay } = await import("./enrollment/router.js");
  const { publicUrl, browserUrl } = auth;
  const { links } = linksOf(publicUrl, browserUrl);
  const { signingKey: key, lifetimes, allowedApps } = auth;
  const holders = {
    people,
    provider: identityIn(config) ?? null,
    hasAccount: hasAccountIn(enrolled),
  };
  keepTidy(kept, holders, log);
  const server = startAuthorizationServer({
    ...kept,
    addresses: addressesOf(publicUrl, browserUrl),
    key,
    lifetimes,
    allowedApps,
    holders,
    askAt: (id) => askAt(links, id),
    refusalPage: (code) =>
      refusalOnTheWay({ links, version, hasApps: true }, code),
    log,
    now: () => new Date(),
    random: randomBytes,
  });
  return {
    handedOver: { takes, handle: server.handle },
    apps: {
      server,
      connections: kept.connections,
      rows: kept.appRows,
      connectionDays: connectionDaysOf(lifetimes),
    },
  };
}

/**
 * A sweep that removes dead workers' copies, and says in the log when one
 * stays, never which. It runs after every worker, so it says so once per copy.
 */
export function createSweep(tempRoot: string, log: Log): () => number {
  const told = new Set<string>();
  const onLeft = (code: string, dir: string) => {
    if (told.has(dir)) return;
    told.add(dir);
    log.write({
      level: "error",
      event: "sweep",
      outcome: "failed",
      code,
      message:
        "Could not remove a budget copy a stopped worker left behind; each sweep tries again, and this is logged once.",
    });
  };
  return () => sweepStaleCopies(tempRoot, { onLeft });
}

export async function main(): Promise<void> {
  const startLog = streamLog(syncStderr);
  const tempRoot = tmpdir();
  let { log, flush } = servingLog("stdio", startLog);
  // Not `log` as it is now: it is another once serving.
  const sweep = createSweep(tempRoot, { write: (entry) => log.write(entry) });
  const spawn = () => forkWorker(WORKER_ENTRY, process.env);
  const swept = sweep();
  if (swept > 0) {
    startLog.write({
      level: "warn",
      event: "sweep",
      count: swept,
      message: "Removed budget copies a stopped run left behind.",
    });
  }
  const configured = await configure({
    env: process.env,
    log,
    files: CONFIG_FILES,
    openEnrolled: async (config, auth, map) => {
      // Only with the page on: it loads node:sqlite.
      const { openEnrolled } = await import("./enrollment/open.js");
      return openEnrolled(config, auth, map, {
        // Not `log` as it is now: it is another once serving.
        log: { write: (entry) => log.write(entry) },
        now: () => new Date(),
        random: randomBytes,
      });
    },
    createPool: (config, people) => {
      ({ log, flush } = servingLog(config.transport, startLog));
      return createPrincipalPool(people, (personId) => {
        // One line for all of a person's budgets (decision 0036).
        const turns = createTurns({
          timeoutMs: config.readTimeoutMs,
          maxWaiting: DEFAULT_MAX_WAITING,
        });
        return (budget, after) =>
          createWorkerSource({
            spawn,
            spec: () => ({ ...budget.workerSpec(), tempRoot }),
            after,
            writes: budget.writes,
            turns,
            requestTimeoutMs: config.readTimeoutMs,
            sweep,
            log: withBudget(withPrincipal(log, personId), budget.id),
          });
      });
    },
  });
  if (configured === null) {
    process.exitCode = 1;
    return;
  }
  const { pool } = configured;
  const enrollment =
    configured.transport === "http" ? configured.config.enrollment : null;
  /** For the page alone: a key someone just pasted is nobody's yet. */
  const checks =
    configured.transport === "http" && enrollment !== null
      ? createBudgetChecks({
          serverUrl: enrollment.serverUrl,
          spawn,
          tempRoot,
          timeoutMs: configured.config.readTimeoutMs,
          sweep,
        })
      : null;
  let started: Started | null = null;

  // On a signal, a crash or a failed check: stop every worker (each
  // removes its copy as it ends; a killed one's is swept), sweep once
  // more, log, exit. This process holds no copy, so the stop can wait
  // for the workers, up to a deadline. Neither an error's text nor its
  // stack is logged: it may name a URL or a path. A second signal or
  // error does nothing, and never reaches Node's default handler, which
  // would print it.
  let exiting = false;
  const exitAfterStop = (code: number, entry?: LogEntry) => {
    if (exiting) return;
    exiting = true;
    const finish = () => {
      sweep();
      if (entry !== undefined) log.write(entry);
      flush();
      process.exit(code);
    };
    setTimeout(finish, STOP_DEADLINE_MS);
    // Over HTTP, takes no new connection; not waited for, as a request
    // under way ends with its worker.
    if (configured.transport === "http") void started?.close();
    Promise.all([pool.stop(), checks?.stop()]).then(finish, finish);
  };
  const onSignal = () => exitAfterStop(0, { level: "info", event: "stop" });
  const onCrash = () =>
    exitAfterStop(1, {
      level: "error",
      event: "crash",
      message: "An unexpected error stopped the server.",
    });
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  // A closed terminal hangs up the whole process group: the workers
  // stop on it too, and this process stops them all.
  process.on("SIGHUP", onSignal);
  process.on("uncaughtException", onCrash);
  process.on("unhandledRejection", onCrash);

  const common = {
    version: packageVersion(),
    clock: () => performance.now(),
    now: () => new Date(),
  };
  if (configured.transport === "http") {
    const { version } = common;
    const tokenMaker = await tokenMakerOf(configured, { version, log });
    started = await launchHttp(configured, {
      ...common,
      log,
      handedOver: tokenMaker?.handedOver,
      auth: createAuth(configured.config.auth, {
        readFile: (path) => readFile(path, "utf8"),
        fetch: globalThis.fetch,
        now: common.now,
        people: configured.people,
        connections: configured.enrolled?.kept?.connections,
        hasAccount: hasAccountIn(configured.enrolled),
      }),
      pages:
        checks === null
          ? undefined
          : await pagesOf(configured, {
              version,
              checks,
              apps: tokenMaker?.apps ?? null,
              log,
            }),
      serve: serveOverHttp,
    });
  } else {
    const { served, principalId, checkTimeoutMs, hints } = configured;
    started = await launch(served, {
      ...common,
      log: withPrincipal(log, principalId),
      serve: serveOverStdio,
      check: (sources) => checkBudgets(sources, checkTimeoutMs, hints),
    });
  }
  // A check that timed out may still hold its worker.
  if (started === null) exitAfterStop(1);
}
