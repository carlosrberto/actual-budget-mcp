// Enrolling through the page, and what an MCP client signed in as the same
// person then reads: the budget they picked, nobody else's, and nothing any
// more once they changed or removed it. Run at each provider.
//
// The tests of one server are in order: each goes on from the one before.

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { request } from "node:http";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { Client } from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, it } from "vitest";
import type { SeededPerson } from "../global-setup.js";
import { createApiKey, renameBudget } from "../harness/actual-server.js";
import {
  CLIENT_ID,
  idOf,
  ODD_NAME,
  type PersonName,
} from "../harness/oidc-providers.js";
import type { Browser } from "./browser.js";
import { context } from "./helpers.js";
import { leakedSecrets, logLines } from "./mcp.js";
import { type PageServer, signedIn } from "./page.js";
import { signIn } from "./sign-in.js";

const HEADERS = {
  "cache-control": "no-store",
  "referrer-policy": "same-origin",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
};

/** Pastes a key: on the first page, or, with a budget already, on its own. */
export async function pasteKey(
  browser: Browser,
  apiKey: string,
): Promise<void> {
  if (!browser.forms().some((form) => form.includes('name="api_key"'))) {
    await browser.follow("Add a budget");
  }
  await browser.submit({ api_key: apiKey }, "/key");
}

/**
 * Pastes a key, and picks the budget of `person`, with the names it needs
 * when it is another.
 */
export async function enroll(
  browser: Browser,
  apiKey: string,
  person: SeededPerson,
  names: { readonly name?: string; readonly first_name?: string } = {},
): Promise<void> {
  await pasteKey(browser, apiKey);
  await browser.submit(
    {
      sync_id: person.syncId,
      encryption_password: person.encryptionPassword ?? "",
      ...names,
    },
    "/budget",
    (form) => form.includes(`value="${person.syncId}"`),
  );
}

/** A POST with exactly these headers, `Host` too; its status. */
const rawPost = (url: string, headers: Record<string, string>, body: string) =>
  new Promise<number | undefined>((resolve, reject) => {
    request(url, { method: "POST", headers }, (answer) => {
      answer.resume();
      answer.on("end", () => resolve(answer.statusCode));
    })
      .on("error", reject)
      .end(body);
  });

const formTokenOf = ({ page }: Browser) =>
  /name="form_token" value="([^"]+)"/.exec(page.html)?.[1] ?? "?";

/** An MCP client, signed in at the provider from the server's address. */
export async function clientOf(
  { publicUrl, provider }: PageServer,
  name: PersonName,
) {
  const signed = await signIn(publicUrl, {
    clientId: CLIENT_ID,
    form: provider.form(name),
  });
  return { ...signed, client: await signed.connect() };
}

export const accountsOf = async (client: Client) =>
  JSON.stringify(
    await client.callTool({ name: "list_accounts", arguments: {} }),
  );

/**
 * What an answer of `list_accounts` is: a person's accounts and none of the
 * others', or, for a test that fails, what it was instead. A refusal's text
 * is this server's own, and has no secret.
 */
export const whoseAccounts = (
  answer: string,
  person: SeededPerson,
  ...others: readonly SeededPerson[]
): string => {
  const { isError, content } = JSON.parse(answer) as {
    isError?: boolean;
    content?: { text?: string }[];
  };
  if (isError === true) return `refused: ${content?.[0]?.text}`;
  const has = ({ accountIds }: SeededPerson) =>
    Object.values(accountIds).some((id) => answer.includes(id));
  if (others.some(has)) return "another person's";
  return has(person) ? "theirs" : "nobody's";
};

export function itEnrollsPeople(
  running: () => PageServer,
  providerSecrets: readonly string[],
): void {
  describe("enrolling", () => {
    const { userA, userB, userD, userE, serverUrl, session, serverEntry } =
      context();
    const browsers: Browser[] = [];
    const tokens: string[] = [];
    /** Each one's last access token. */
    const bearer = new Map<PersonName, string>();
    let a: Browser;
    let b: Browser;
    let clientA: Client;
    let clientB: Client;
    /** Opens the budgets of A and of B. */
    let bothKey: string;

    const enter = async (name: PersonName) => {
      const browser = await signedIn(running(), name);
      browsers.push(browser);
      return browser;
    };
    const connect = async (name: PersonName) => {
      const { client, accessToken, idToken } = await clientOf(running(), name);
      tokens.push(accessToken, ...(idToken === undefined ? [] : [idToken]));
      bearer.set(name, accessToken);
      return client;
    };
    const rows = () => running().files.withPeople((people) => people.all());

    beforeAll(async () => {
      bothKey = await createApiKey(
        serverUrl,
        session,
        `both, for ${running().pageUrl}`,
        [userA.cloudFileId, userB.cloudFileId],
      );
    });

    it("someone the rule doesn't allow gets no form, and nothing by forging one", async () => {
      const stranger = await enter("user-c");
      expect(stranger.page.status).toBe(403);
      expect(stranger.page.html).not.toContain("api_key");
      const { pageUrl, proxy } = running();
      const before = proxy.requests.length;
      const forged = await fetch(`${pageUrl}/key`, {
        method: "POST",
        redirect: "manual",
        headers: {
          origin: new URL(pageUrl).origin,
          "sec-fetch-site": "same-origin",
          cookie: [...stranger.cookiesOf(pageUrl)]
            .map(([name, value]) => `${name}=${value}`)
            .join("; "),
        },
        body: new URLSearchParams({
          form_token: formTokenOf(stranger),
          api_key: userA.apiKey,
        }),
      });
      expect(forged.status).toBe(403);
      expect(await forged.text()).toContain("You can&#39;t enroll here");
      expect(proxy.requests.length).toBe(before);
      expect(rows()).toEqual([]);
    });

    it("user A enrolls with a key for two budgets, and reads the one picked", async () => {
      a = await enter("user-a");
      await a.submit({ api_key: bothKey }, "/key");
      expect(a.page.html).toContain(userA.syncId);
      expect(a.page.html).toContain(userB.syncId);
      expect(rows()).toEqual([]);
      await a.submit({ sync_id: userA.syncId }, "/budget");
      expect(a.page.html).toContain("You are connected");
      await a.follow("Connect an app");
      expect(a.page.html).toContain(running().publicUrl);
      clientA = await connect("user-a");
      expect(whoseAccounts(await accountsOf(clientA), userA, userB)).toBe(
        "theirs",
      );
    });

    it("user B's encrypted budget needs its password, the right one", async () => {
      b = await enter("user-b");
      await b.submit({ api_key: userB.apiKey }, "/key");
      const pick = async (encryption_password: string) => {
        await b.open(running().pageUrl);
        await b.submit(
          { sync_id: userB.syncId, encryption_password },
          "/budget",
        );
        return b.page.status;
      };
      expect(await pick("")).toBe(422);
      expect(await pick("not the password")).toBe(422);
      expect(b.page.html).toContain("doesn&#39;t open the budget");
      expect(rows()).toHaveLength(1);
      expect(await pick(userB.encryptionPassword ?? "")).toBe(200);
      clientB = await connect("user-b");
      expect(whoseAccounts(await accountsOf(clientB), userB, userA)).toBe(
        "theirs",
      );
      expect(whoseAccounts(await accountsOf(clientA), userA, userB)).toBe(
        "theirs",
      );
    });

    it("a request with one check failing changes nothing", async () => {
      const { pageUrl, server } = running();
      await b.open(pageUrl);
      await a.open(pageUrl);
      const refusals = () =>
        logLines(server.stderr())
          .filter(({ outcome }) => outcome !== "ok")
          .map(({ code }) => code);
      const already = refusals().length;
      const before = rows();
      const { host, origin } = new URL(pageUrl);
      const good = {
        host,
        origin,
        "sec-fetch-site": "same-origin",
        "content-type": "application/x-www-form-urlencoded",
        cookie: [...b.cookiesOf(pageUrl)]
          .map(([name, value]) => `${name}=${value}`)
          .join("; "),
      };
      const token = `form_token=${formTokenOf(b)}`;
      const without = (name: keyof typeof good) =>
        Object.fromEntries(
          Object.entries(good).filter(([key]) => key !== name),
        );
      const forged: [string, Record<string, string>, string, number][] = [
        ["Host", { ...good, host: "other.example" }, token, 403],
        ["no Origin", without("origin"), token, 403],
        ["null Origin", { ...good, origin: "null" }, token, 403],
        ["Origin", { ...good, origin: "https://other.example" }, token, 403],
        ["site", { ...good, "sec-fetch-site": "cross-site" }, token, 403],
        ["no session", without("cookie"), token, 303],
        ["another's token", good, `form_token=${formTokenOf(a)}`, 403],
        ["a field twice", good, `${token}&${token}`, 403],
        ["too large", good, `${token}&x=${"x".repeat(9000)}`, 413],
      ];
      for (const [what, headers, body, status] of forged) {
        const answer = await rawPost(`${pageUrl}/remove`, headers, body);
        expect([what, answer]).toEqual([what, status]);
      }
      expect(rows()).toEqual(before);
      // Which check each met: the server's own, or the page's.
      await expect
        .poll(() => refusals().slice(already))
        .toEqual([
          "host-not-allowed",
          "origin-not-ours",
          "origin-not-allowed",
          "origin-not-allowed",
          "cross-site",
          "bad-form-token",
          "unexpected-field",
          "body-too-large",
        ]);
    });

    it("the page's session is nothing to MCP, nor a client's token to the page", async () => {
      const { pageUrl, publicUrl } = running();
      await b.open(pageUrl);
      const before = rows();
      const { host, origin } = new URL(pageUrl);
      const cookie = [...b.cookiesOf(pageUrl)]
        .map(([name, value]) => `${name}=${value}`)
        .join("; ");
      const authorization = `Bearer ${bearer.get("user-b")}`;
      const json = { host, "content-type": "application/json" };
      expect(await rawPost(publicUrl, { ...json, cookie }, "{}")).toBe(401);
      // The token is good where it belongs.
      expect(
        await rawPost(publicUrl, { ...json, authorization }, "{}"),
      ).not.toBe(401);
      const form = {
        host,
        origin,
        "sec-fetch-site": "same-origin",
        "content-type": "application/x-www-form-urlencoded",
      };
      const token = `form_token=${formTokenOf(b)}`;
      const remove = `${pageUrl}/remove`;
      expect(await rawPost(remove, { ...form, authorization }, token)).toBe(
        303,
      );
      expect(rows()).toEqual(before);
      // That form was good, but for its session.
      expect(await rawPost(remove, { ...form, cookie }, "form_token=x")).toBe(
        403,
      );
    });

    it("someone in the file can't enroll, and is refused when in both", async () => {
      const { files, pageUrl, proxy } = running();
      const admin = await enter("admin-d");
      expect(admin.page.html).toContain("budget is connected");
      expect(admin.page.html).not.toContain("api_key");
      const client = await connect("admin-d");
      expect(whoseAccounts(await accountsOf(client), userD, userA, userB)).toBe(
        "theirs",
      );
      const { issuer, claim } = rows()[0] ?? { issuer: "?", claim: "?" };
      const who = { issuer, claim, identity: idOf("admin-d") };
      files.withPeople((people) =>
        people.enroll(who, {
          label: "",
          serverUrl: proxy.url,
          syncId: userA.syncId,
          credential: { apiKey: userA.apiKey },
        }),
      );
      await expect(accountsOf(client)).rejects.toThrow();
      expect(whoseAccounts(await accountsOf(clientB), userB, userA)).toBe(
        "theirs",
      );
      await admin.open(pageUrl);
      expect(admin.page.html).toContain("You have access twice");
      await admin.submit({}, "/remove");
      expect(whoseAccounts(await accountsOf(client), userD, userA)).toBe(
        "theirs",
      );
    });

    it("a budget's name, and a person's, are shown as text", async () => {
      await renameBudget(serverUrl, session, userE.cloudFileId, ODD_NAME);
      await b.open(running().pageUrl);
      await pasteKey(b, userE.apiKey);
      expect(b.page.html).toContain("&#60;script&#62;alert(1)");
      for (const { page } of browsers) {
        expect(page.html).not.toContain("<script>");
      }
      // Forgets that key; the one enrolled stays.
      await pasteKey(b, userB.apiKey);
    });

    it("a wrong key is refused, and changes nothing", async () => {
      const before = rows();
      await pasteKey(b, `actual_${"x".repeat(43)}`);
      expect(b.page.status).toBe(422);
      expect(b.page.html).toContain("Actual refused that key");
      expect(rows()).toEqual(before);
      await b.open(running().pageUrl);
    });

    it("writes are absent, there once on, and of one budget when there are two", async () => {
      const { pageUrl, files } = running();
      const names = async () =>
        (await clientA.listTools()).tools.map(({ name }) => name);
      expect(await names()).not.toContain("create_transaction");
      const id = rows().find(({ budgets }) =>
        budgets.some(({ syncId }) => syncId === userA.syncId),
      )?.id as string;
      files.withPeople((people) => people.setWrites(id, userA.syncId, true));
      expect(await names()).toContain("create_transaction");
      await a.open(pageUrl);
      expect(a.page.html).toContain("Read and write<");
      // A second budget: each tool then takes which, and changes stay the
      // first one's.
      await enroll(a, userD.apiKey, userD, {
        name: "Other",
        first_name: "Mine",
      });
      expect(a.page.html).toContain("Your budgets");
      expect(await names()).toEqual(
        expect.arrayContaining(["list_budgets", "create_transaction"]),
      );
      const listed = await clientA.callTool({
        name: "list_budgets",
        arguments: {},
      });
      expect(listed.structuredContent).toEqual({
        budgets: [
          { name: "Mine", canChange: true },
          { name: "Other", canChange: false },
        ],
      });
      // The client that was connected already is told to say which.
      expect(whoseAccounts(await accountsOf(clientA), userA)).toMatch(
        /^refused: .*"Mine", "Other"/,
      );
      const accountsIn = async (budget: string) =>
        JSON.stringify(
          await clientA.callTool({
            name: "list_accounts",
            arguments: { budget },
          }),
        );
      expect(whoseAccounts(await accountsIn("Mine"), userA, userD)).toBe(
        "theirs",
      );
      expect(whoseAccounts(await accountsIn("Other"), userD, userA)).toBe(
        "theirs",
      );
      // The first removed, they have one again, D's, which can't be changed.
      await a.submit({}, "/remove-budget", (form) =>
        form.includes(`value="${userA.syncId}"`),
      );
      expect(await names()).not.toContain("create_transaction");
      expect(await names()).not.toContain("list_budgets");
      expect(
        whoseAccounts(await accountsOf(clientA), userD, userA, userB),
      ).toBe("theirs");
    });

    it("someone who removes their key is refused at the next request", async () => {
      await a.submit({}, "/remove");
      expect(a.page.html).toContain("You aren't connected yet");
      await expect(accountsOf(clientA)).rejects.toThrow();
      expect(whoseAccounts(await accountsOf(clientB), userB, userA)).toBe(
        "theirs",
      );
      // And may come back.
      await enroll(a, userA.apiKey, userA);
      expect(whoseAccounts(await accountsOf(clientA), userA, userD)).toBe(
        "theirs",
      );
    });

    it("every answer has the page's headers", () => {
      for (const { page } of browsers) {
        expect(Object.fromEntries(page.headers)).toMatchObject(HEADERS);
        expect(page.headers.get("content-security-policy")).toMatch(
          /default-src 'none'.*frame-ancestors 'none'/,
        );
      }
    });

    it("no secret is in the log, the database or its backup", async () => {
      const { files, server, env, pageUrl } = running();
      const backup = join(dirname(files.databasePath), "copy.sqlite");
      await promisify(execFile)(
        process.execPath,
        [serverEntry, "enrollment", "backup", backup],
        { env: { PATH: process.env.PATH ?? "", ...env } },
      );
      const cookies = browsers.flatMap((browser) => [
        ...browser.cookiesOf(pageUrl).values(),
      ]);
      const codes = browsers
        .flatMap(({ seen }) => seen)
        .filter((text) => text.startsWith(`${pageUrl}/callback?`))
        .map((url) => new URL(url).searchParams.get("code") ?? "?");
      expect(cookies.length).toBeGreaterThan(0);
      expect(codes.length).toBe(browsers.length);
      const secrets = [
        userA.apiKey,
        userB.apiKey,
        userD.apiKey,
        bothKey,
        userB.encryptionPassword ?? "?",
        files.sealingKey,
        ...cookies,
        ...codes,
        ...tokens,
        ...providerSecrets,
      ];
      const database = await readFile(files.databasePath, "latin1");
      const copy = await readFile(backup, "latin1");
      expect(copy).toContain(rows()[0]?.id);
      for (const text of [server.stderr(), server.stdout(), database, copy]) {
        expect(leakedSecrets(text, secrets)).toEqual([]);
      }
      // Nor does the page ever send a key or a password back.
      const shown = browsers.flatMap(({ seen }) => seen).join("\n");
      expect(leakedSecrets(shown, secrets.slice(0, 6))).toEqual([]);
      const done = logLines(server.stderr())
        .filter(({ event }) => event === "enroll")
        .map(({ code }) => code);
      expect(done).toContain("enrolled");
      expect(done).toContain("left");
    });
  });
}
