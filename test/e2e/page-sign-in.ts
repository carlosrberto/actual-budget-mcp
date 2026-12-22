// Signing in to the page at a real provider, and out of it.

import { expect, it } from "vitest";
import {
  SESSION_COOKIE,
  SIGN_IN_COOKIE,
} from "../../src/enrollment/cookies.js";
import { Browser } from "./browser.js";
import { logLines } from "./mcp.js";
import { type PageServer, signedIn } from "./page.js";

export function itSignsPeopleIn(running: () => PageServer): void {
  it("someone signs in, is told who they are, and signs out", async () => {
    const { pageUrl, server } = running();
    const browser = await signedIn(running(), "user-a");
    expect(browser.page.url.href).toBe(pageUrl);
    expect(browser.page.html).toContain("Signed in as");
    expect([...browser.cookiesOf(pageUrl).keys()]).toEqual([SESSION_COOKIE]);
    expect(logLines(server.stderr()).at(-1)).toMatchObject({
      event: "enroll",
      outcome: "ok",
      code: "signed-in",
    });
    await browser.submit({}, "/sign-out");
    expect(browser.page.html).not.toContain("Signed in as");
    expect(browser.cookiesOf(pageUrl).size).toBe(0);
  });

  it("an answer brought to another browser signs nobody in", async () => {
    const { pageUrl, provider } = running();
    const [mine, theirs] = [new Browser(), new Browser()];
    await mine.open(pageUrl);
    await mine.follow("Sign in");
    // The provider's answer, followed in the browser that didn't ask.
    await mine.submit(provider.form("user-a"));
    const answer = mine.seen.find((text) =>
      text.startsWith(`${pageUrl}/callback?`),
    );
    expect(answer).toBeDefined();
    await theirs.open(`${pageUrl}/sign-in`);
    expect(theirs.cookiesOf(pageUrl).has(SIGN_IN_COOKIE)).toBe(true);
    await theirs.open(answer ?? "");
    expect(theirs.page.status).toBe(403);
    expect(theirs.cookiesOf(pageUrl).has(SESSION_COOKIE)).toBe(false);
  });

  it("someone who types a wrong password isn't signed in", async () => {
    const { pageUrl, provider } = running();
    const browser = new Browser();
    await browser.open(pageUrl);
    await browser.follow("Sign in");
    await browser.submit({ ...provider.form("user-a"), password: "wrong" });
    await browser.open(pageUrl);
    expect(browser.page.html).not.toContain("Signed in as");
  });
}
