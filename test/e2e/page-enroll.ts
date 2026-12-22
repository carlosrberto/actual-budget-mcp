// Enrolling through the page, and what an MCP client signed in as the same
// person then reads: the budget they picked, nobody else's, and nothing any
// more once they changed or removed it. Run at each provider.
//
// The tests of one server are in order: each goes on from the one before.

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { Client } from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, it } from "vitest";
import type { SeededPerson } from "../global-setup.js";
import { createApiKey } from "../harness/actual-server.js";
import { CLIENT_ID, type PersonName } from "../harness/oidc-providers.js";
import type { Browser } from "./browser.js";
import { context } from "./helpers.js";
import { leakedSecrets, logLines } from "./mcp.js";
import { type PageServer, signedIn } from "./page.js";
import { signIn } from "./sign-in.js";

const HEADERS = {
  "cache-control": "no-store",
  "referrer-policy": "same-origin",
  "x-content-type-options": "nosniff",
};

/** Pastes a key, and picks the budget of `person`. */
export async function enroll(
  browser: Browser,
  apiKey: string,
  person: SeededPerson,
): Promise<void> {
  await browser.submit({ api_key: apiKey }, "/key");
  await browser.submit(
    {
      sync_id: person.syncId,
      encryption_password: person.encryptionPassword ?? "",
    },
    "/budget",
  );
}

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

/** Whether an answer has a person's accounts, and none of the others'. */
export const isOnlyOf = (
  answer: string,
  person: SeededPerson,
  ...others: readonly SeededPerson[]
) => {
  const has = ({ accountIds }: SeededPerson) =>
    Object.values(accountIds).some((id) => answer.includes(id));
  return has(person) && !others.some(has);
};

export function itEnrollsPeople(
  running: () => PageServer,
  providerSecrets: readonly string[],
): void {
  describe("enrolling", () => {
    const { userA, userB, userD, serverUrl, session, serverEntry } = context();
    const browsers: Browser[] = [];
    const tokens: string[] = [];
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
      const token = /name="form_token" value="([^"]+)"/.exec(
        stranger.page.html,
      )?.[1];
      expect(token).toBeDefined();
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
          form_token: token ?? "",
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
      expect(a.page.html).toContain(running().publicUrl);
      clientA = await connect("user-a");
      expect(isOnlyOf(await accountsOf(clientA), userA, userB)).toBe(true);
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
      expect(isOnlyOf(await accountsOf(clientB), userB, userA)).toBe(true);
      expect(isOnlyOf(await accountsOf(clientA), userA, userB)).toBe(true);
    });

    it("a wrong key is refused, and changes nothing", async () => {
      const before = rows();
      await b.submit({ api_key: `actual_${"x".repeat(43)}` }, "/key");
      expect(b.page.status).toBe(422);
      expect(b.page.html).toContain("Actual refused that key");
      expect(rows()).toEqual(before);
      await b.open(running().pageUrl);
    });

    it("writes are absent, there once on, and gone with another budget", async () => {
      const tools = async () =>
        (await clientA.listTools()).tools.map(({ name }) => name);
      expect(await tools()).not.toContain("create_transaction");
      const id = rows().find(({ stored }) => stored?.syncId === userA.syncId)
        ?.id as string;
      running().files.withPeople((people) => people.setWrites(id, true));
      expect(await tools()).toContain("create_transaction");
      await a.open(running().pageUrl);
      expect(a.page.html).toContain("and change it");
      await enroll(a, userD.apiKey, userD);
      expect(await tools()).not.toContain("create_transaction");
      // The client that was connected already, at its next request.
      expect(isOnlyOf(await accountsOf(clientA), userD, userA, userB)).toBe(
        true,
      );
    });

    it("someone who removes their key is refused at the next request", async () => {
      await a.submit({}, "/remove");
      expect(a.page.html).toContain("You aren't connected yet");
      await expect(accountsOf(clientA)).rejects.toThrow();
      expect(isOnlyOf(await accountsOf(clientB), userB, userA)).toBe(true);
      // And may come back.
      await enroll(a, userA.apiKey, userA);
      expect(isOnlyOf(await accountsOf(clientA), userA, userD)).toBe(true);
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
      const backup = join(dirname(files.keyPath), "copy.sqlite");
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
