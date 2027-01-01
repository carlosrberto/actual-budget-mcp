// A maker of tokens as the server starts one, on a real database file and a
// real `node:http` server of this machine alone; and an AI app and a browser
// to ask it things. All of it invented: the apps, the people, the addresses.

import { createHash, randomBytes } from "node:crypto";
import { createServer, get } from "node:http";
import type { AddressInfo } from "node:net";
import { type Addresses, addressesOf } from "../connections/addresses.js";
import { type AppRows, createAppRows } from "../connections/app-rows.js";
import { AppUnreadableError } from "../connections/apps.js";
import type { AuthorizationServer } from "../connections/authorization-server.js";
import {
  type Connections,
  createConnections,
} from "../connections/connections.js";
import { identityKey } from "../connections/holder.js";
import { newSigningKey, signingKeyFrom } from "../connections/signing-key.js";
import { startAuthorizationServer } from "../connections/start.js";
import { CONNECTION_TABLES } from "../connections/tables.js";
import { lifetimesOf } from "../connections/terms.js";
import { BROWSER_COOKIE } from "../cookies.js";
import type { LogEntry } from "../log/index.js";
import type { Found, PersonIdentity } from "../principals/directory.js";
import { type Database, openDatabase } from "../storage/database.js";
import { sealingKeysFrom } from "../storage/key-file.js";
import { createRowSealer, type RowSealer } from "../storage/row-seal.js";
import { fakePerson } from "./fake-people.js";

export const PUBLIC_URL = "https://mcp.example.com/mcp";
export const PROVIDER = { issuer: "https://auth.example.com", claim: "sub" };

/** An app on the web, and one on the person's computer, by their documents. */
export const WEB_APP = "https://app.example.com/oauth/client.json";
export const WEB_BACK = "https://app.example.com/callback";
export const LOCAL_APP = "https://cli.example.com/oauth/client.json";
export const LOCAL_BACK = "http://localhost/callback";

const documentOf = (id: string, name: string, back: readonly string[]) =>
  JSON.stringify({
    client_id: id,
    client_name: name,
    redirect_uris: back,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  });

export const DOCUMENTS: Readonly<Record<string, string>> = {
  [WEB_APP]: documentOf(WEB_APP, "An app", [WEB_BACK]),
  [LOCAL_APP]: documentOf(LOCAL_APP, "A command", [LOCAL_BACK]),
};

export const identityOf = (value: string): PersonIdentity => ({
  ...PROVIDER,
  value,
});

/** Everyone with an app connected, once each, in order. */
export const holdersIn = (connections: Connections): readonly string[] =>
  [...new Set(connections.all().map(({ personId }) => personId))].sort();

/** Someone as the directory has them, `value` at the provider. */
export const personAs = (id: string, value = `${id}-at-provider`): Found => {
  const person = { ...fakePerson(id), identity: identityOf(value) };
  return { kind: "person", person };
};

export const rowSealerOf = (...bytes: number[]): RowSealer =>
  createRowSealer(
    sealingKeysFrom(
      bytes
        .map((byte) => Buffer.alloc(32, byte).toString("base64url"))
        .join("\n"),
    ),
  );

export interface TestServer {
  /** Where it listens: what an app would reach through a proxy. */
  readonly local: string;
  readonly addresses: Addresses;
  readonly server: AuthorizationServer;
  readonly connections: Connections;
  readonly appRows: AppRows;
  readonly database: Database;
  /** By id: change it, and the next request sees it. */
  readonly people: Map<string, Found>;
  /** By address: text, or nothing for one that can't be read. */
  readonly documents: Map<string, string>;
  readonly read: string[];
  readonly logged: LogEntry[];
  /** Every answer's text and headers, to look for a secret in. */
  readonly answered: string[];
  /** Set, and each call to the database throws. */
  readonly outage: { on: boolean; afterWrites?: number };
  close(): Promise<void>;
}

export interface TestServerOptions {
  readonly path: string;
  readonly signingKey?: string;
  readonly sealer?: RowSealer;
  readonly browserUrl?: string;
  readonly publicUrl?: string;
  readonly allowedApps?: readonly string[];
  readonly connectionDays?: number;
  readonly tokenMinutes?: number;
  readonly documents?: Readonly<Record<string, string>>;
}

export const TEST_SIGNING_KEY = newSigningKey();

/** The time is `Date`'s, as the library has no clock to be given. */
const now = () => new Date();

/** A database whose every call can be made to fail. */
function failing(
  database: Database,
  outage: { on: boolean; afterWrites?: number },
): Database {
  const or = <A extends unknown[], R>(call: (...args: A) => R) =>
    function orFail(...args: A): R {
      if (outage.on) throw new Error("the disk is gone: secret-in-an-error");
      return call(...args);
    };
  return {
    get: or(database.get),
    all: or(database.all),
    run: or((...args) => {
      if (outage.afterWrites !== undefined) {
        if (outage.afterWrites === 0) throw new Error("the disk is full");
        outage.afterWrites -= 1;
      }
      return database.run(...args);
    }),
    transaction: or(database.transaction) as Database["transaction"],
    close: database.close,
  };
}

export async function startTestServer(
  options: TestServerOptions,
): Promise<TestServer> {
  const outage: TestServer["outage"] = { on: false };
  const database = failing(
    openDatabase(options.path, [CONNECTION_TABLES]),
    outage,
  );
  const sealer = options.sealer ?? rowSealerOf(1);
  const publicUrl = options.publicUrl ?? PUBLIC_URL;
  const addresses = addressesOf(publicUrl, options.browserUrl ?? null);
  const lifetimes = lifetimesOf({
    tokenMinutes: options.tokenMinutes ?? 60,
    connectionDays: options.connectionDays ?? 180,
  });
  const connections = createConnections({
    database,
    sealer,
    resource: publicUrl,
    lifetimes,
    now,
  });
  const appRows = createAppRows({ database, sealer, now });
  const people = new Map([
    ["person-a", personAs("person-a")],
    ["person-b", personAs("person-b")],
  ]);
  const byId = (id: string): Found => people.get(id) ?? { kind: "none" };
  const documents = new Map(Object.entries(options.documents ?? DOCUMENTS));
  const read: string[] = [];
  const logged: LogEntry[] = [];
  const answered: string[] = [];
  const server = startAuthorizationServer({
    addresses,
    key: signingKeyFrom(options.signingKey ?? TEST_SIGNING_KEY),
    lifetimes,
    allowedApps: options.allowedApps ?? null,
    database,
    connections,
    appRows,
    holders: {
      provider: PROVIDER,
      people: {
        byId,
        find: ({ value }) =>
          [...people.values()].find(
            (one) =>
              one.kind === "person" && one.person.identity?.value === value,
          ) ?? { kind: "none" },
      },
    },
    askAt: (id) => `/ask?request=${id}`,
    refusalPage: (code) => ({
      status: code === "unavailable" || code === "app-unreadable" ? 503 : 400,
      headers: { "Content-Type": "text/html" },
      body: `<p>${code}</p>`,
    }),
    read: async (address) => {
      read.push(address);
      const text = documents.get(address);
      if (text === undefined) {
        throw new AppUnreadableError("document-unreachable");
      }
      return text;
    },
    log: { write: (entry) => logged.push(entry) },
    now,
    random: randomBytes,
  });
  const http = createServer((request, response) => {
    void server.handle(request, response);
  });
  await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
  const local = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  return {
    local,
    addresses,
    server,
    connections,
    appRows,
    database,
    people,
    documents,
    read,
    logged,
    answered,
    outage,
    async close() {
      http.closeAllConnections();
      await new Promise((done) => http.close(done));
      outage.on = false;
      database.close();
    },
  };
}

/** What `/token` answers, whichever it is. */
export interface TokenAnswer {
  readonly status: number;
  readonly headers: Headers;
  readonly body: {
    readonly access_token?: string;
    readonly refresh_token?: string;
    readonly expires_in?: number;
    readonly token_type?: string;
    readonly scope?: string;
    readonly error?: string;
  };
}

/** What is at an address, asked for by a name: `fetch` sends no other `Host`. */
const getAs = (url: string, headers: Record<string, string>) =>
  new Promise<Response>((done, failed) => {
    get(url, { headers }, async (answer) => {
      try {
        const text = (await answer.toArray()).join("");
        const all = new Headers();
        for (const [name, values] of Object.entries(answer.headersDistinct)) {
          for (const value of values ?? []) all.append(name, value);
        }
        done(
          new Response(text, { status: answer.statusCode ?? 0, headers: all }),
        );
      } catch (thrown) {
        failed(thrown);
      }
    }).on("error", failed);
  });

/** A browser: it keeps its cookies, and follows nothing by itself. */
export function createBrowser(t: TestServer) {
  const cookies = new Map<string, string>();
  return {
    cookies,
    /** Its cookie, as the page that asks gets it. */
    id: () => cookies.get(BROWSER_COOKIE) ?? null,
    async go(address: string, host?: string): Promise<Response> {
      const { pathname, search } = new URL(address, t.local);
      const response = await getAs(`${t.local}${pathname}${search}`, {
        // As a proxy passes it on.
        host: host ?? new URL(t.addresses.browserBase).host,
        cookie: [...cookies].map((pair) => pair.join("=")).join("; "),
      });
      for (const line of response.headers.getSetCookie()) {
        const pair = line.split(";", 1)[0] ?? "";
        const at = pair.indexOf("=");
        cookies.set(pair.slice(0, at), pair.slice(at + 1));
      }
      return response;
    },
  };
}
export type Browser = ReturnType<typeof createBrowser>;

const locationOf = (response: Response) =>
  new URL(response.headers.get("location") ?? "", "https://here.invalid");

/** An AI app, which knows how to ask, and what it was given. */
export function createApp(
  t: TestServer,
  id = WEB_APP,
  back = WEB_BACK,
  secret?: string,
) {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");

  const authorizeUrl = (more: Record<string, string | undefined> = {}) => {
    const asked = {
      response_type: "code",
      client_id: id,
      redirect_uri: back,
      code_challenge: challenge,
      code_challenge_method: "S256",
      resource: t.addresses.resource,
      state: "the-state",
      scope: "budget offline_access",
      ...more,
    };
    const query = Object.entries(asked).filter(
      (pair): pair is [string, string] => pair[1] !== undefined,
    );
    return `${t.addresses.authorize}?${new URLSearchParams(query)}`;
  };

  const post = async (
    path: string,
    form: Record<string, string | undefined>,
    headers: Record<string, string> = {},
  ): Promise<TokenAnswer> => {
    const fields = Object.entries({
      client_id: id,
      client_secret: secret,
      ...form,
    }).filter((pair): pair is [string, string] => pair[1] !== undefined);
    const response = await fetch(`${t.local}${path}`, {
      method: "POST",
      headers,
      body: new URLSearchParams(fields),
    });
    const text = await response.text();
    if (response.status !== 200) t.answered.push(text);
    return {
      status: response.status,
      headers: response.headers,
      body: text === "" ? {} : JSON.parse(text),
    };
  };

  /** Asks, in a browser; the id of the request that now waits there. */
  const ask = async (browser: Browser, more = {}) => {
    const response = await browser.go(authorizeUrl(more));
    return locationOf(response).searchParams.get("request") ?? "";
  };

  /** Someone signs in and presses "Allow"; where the browser ends up. */
  const allowed = async (
    personId = "person-a",
    browser = createBrowser(t),
    more = {},
  ) => {
    const request = await ask(browser, more);
    const found = t.people.get(personId);
    const identity = found?.kind === "person" ? found.person.identity : null;
    if (!identity) throw new Error("a person of the test has an identity");
    const next = await t.server.allow(request, browser.id(), {
      id: personId,
      identity: identityKey(identity),
    });
    if (next === null) throw new Error("the request was over");
    return locationOf(await browser.go(next));
  };

  const redeem = (code: string, more: Record<string, string> = {}) =>
    post("/token", {
      grant_type: "authorization_code",
      code,
      redirect_uri: back,
      code_verifier: verifier,
      resource: t.addresses.resource,
      ...more,
    });

  const renew = (refreshToken: string, more: Record<string, string> = {}) =>
    post("/token", {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      ...more,
    });

  return {
    id,
    verifier,
    authorizeUrl,
    ask,
    allowed,
    redeem,
    renew,
    post,
    revoke: (token: string, more: Record<string, string> = {}) =>
      post("/revoke", { token, ...more }),
    /** All of it, to a refresh token that works. */
    async connect(personId = "person-a") {
      const code = (await allowed(personId)).searchParams.get("code") ?? "";
      const { status, body } = await redeem(code);
      if (status !== 200) throw new Error(`no tokens: ${body.error}`);
      return {
        code,
        access: body.access_token ?? "",
        refresh: body.refresh_token ?? "",
      };
    },
  };
}
