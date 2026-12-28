// What an admin does on the page, and what an MCP client of the person it
// is done to gets: at the next request, and in the middle of one. Run at
// each provider. The tests of one server are in order.

import type { Client } from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, it } from "vitest";
import { DOWNLOAD_PATH, SYNC_PATH } from "../harness/hold-proxy.js";
import type { PersonName } from "../harness/oidc-providers.js";
import type { Browser } from "./browser.js";
import { context, heldDuring } from "./helpers.js";
import { leakedSecrets, logLines } from "./mcp.js";
import { type PageServer, signedIn } from "./page.js";
import { accountsOf, clientOf, enroll, whoseAccounts } from "./page-enroll.js";

export function itAdministers(running: () => PageServer): void {
  describe("an admin", () => {
    const { userA, userB } = context();
    let admin: Browser;
    let a: Browser;
    let client: Client;
    let id: string;

    /** Does one thing to user A, from the list as it is now. */
    const act = async (action: string) => {
      await admin.open(`${running().pageUrl}/admin`);
      await admin.submit({}, `/admin/${action}`, (form) =>
        form.includes(`value="${id}"`),
      );
      expect(admin.page.status).toBe(200);
    };
    const enter = (name: PersonName) => signedIn(running(), name);
    const isRefused = () => expect(accountsOf(client)).rejects.toThrow();

    beforeAll(async () => {
      const { files } = running();
      files.withPeople((_, database) => {
        database.run("DELETE FROM budgets");
        database.run("DELETE FROM people");
      });
      a = await enter("user-a");
      await enroll(a, userA.apiKey, userA);
      id = files.withPeople((people) => people.all()[0]?.id ?? "");
      ({ client } = await clientOf(running(), "user-a"));
      admin = await enter("admin-d");
    });

    it("sees who is enrolled, and no budget of theirs", async () => {
      await admin.follow("People");
      expect(admin.page.html).toContain(id);
      expect(admin.page.html).not.toContain(userA.syncId);
      await a.open(`${running().pageUrl}/admin`);
      expect(a.page.status).toBe(403);
    });

    it("stops someone in the middle of a read, and starts them again", async () => {
      const { proxy, pageUrl } = running();
      const { held } = proxy.holdNext(DOWNLOAD_PATH);
      const reading = accountsOf(client);
      await heldDuring(held, reading);
      await act("disable");
      expect(await reading).toContain('"isError":true');
      proxy.refuse();
      await isRefused();
      await a.open(pageUrl);
      expect(a.page.html).not.toContain("Signed in as");
      a = await enter("user-a");
      expect(a.page.html).toContain("stopped your access");
      await act("enable");
      expect(whoseAccounts(await accountsOf(client), userA, userB)).toBe(
        "theirs",
      );
    });

    it("allows changes, and stops someone in the middle of one", async () => {
      const { proxy } = running();
      await act("writes-on");
      const opening = proxy.holdNext(SYNC_PATH);
      const changing = client.callTool({
        name: "create_transaction",
        arguments: {
          account: userA.accountIds.checking,
          amount: "1.00",
          direction: "out",
          date: "2026-12-01",
          requestKey: `stopped-${running().pageUrl}`,
        },
      });
      await heldDuring(opening.held, changing);
      const sending = proxy.holdNext(SYNC_PATH);
      proxy.release();
      await heldDuring(sending.held, changing);
      await act("disable");
      expect(JSON.stringify(await changing)).toContain("write-unconfirmed");
      // It never reaches Actual, so the budget is as the others expect it.
      proxy.refuse();
      await isRefused();
      await act("enable");
      await act("writes-off");
      const { tools } = await client.listTools();
      expect(tools.map(({ name }) => name)).not.toContain("create_transaction");
      expect(await accountsOf(client)).not.toContain('"isError":true');
    });

    it("removes someone, who may come back", async () => {
      await act("remove");
      await isRefused();
      a = await enter("user-a");
      await enroll(a, userA.apiKey, userA);
      expect(whoseAccounts(await accountsOf(client), userA, userB)).toBe(
        "theirs",
      );
    });

    it("leaves a log line for each, with both ids and no secret", () => {
      const { server } = running();
      const lines = logLines(server.stderr()).filter(({ by }) => by);
      expect(lines.map(({ code }) => code)).toEqual([
        "disabled",
        "enabled",
        "writes-on",
        "disabled",
        "enabled",
        "writes-off",
        "removed",
      ]);
      for (const line of lines) {
        expect(line).toMatchObject({ event: "enroll", principal: id });
        expect(line.by).not.toBe(id);
      }
      const secrets = [
        userA.apiKey,
        userA.syncId,
        ...[a, admin].flatMap((browser) => [
          ...browser.cookiesOf(running().pageUrl).values(),
        ]),
      ];
      expect(leakedSecrets(server.stderr(), secrets)).toEqual([]);
    });
  });
}
