import { describe, expect, it } from "vitest";
import { refusalFor } from "./refusals.js";

// Who can help is one of two: the server admin, who has its configuration,
// or an admin, who has the page's list of people.
describe("who a refusal says to ask", () => {
  it.each([
    [
      "not-allowed",
      "This server doesn't let you in with the account you signed in with. Ask the server admin to let you in, or sign out and sign in with another account.",
    ],
    [
      "in-the-file",
      "Your key and budget are set in the server's configuration, not on this page. Ask the server admin to change them.",
    ],
    [
      "person-disabled",
      "An admin of this server stopped it. Ask an admin to start it again.",
    ],
    [
      "row-broken",
      "Your record on this server is damaged. Ask an admin of this server to remove you; then you can enroll again.",
    ],
  ] as const)("%s", (code, text) => {
    expect(refusalFor(code).text).toBe(text);
  });
});

it("says to sign in again only where that is what makes someone an admin", () => {
  expect(refusalFor("admins-only").text).toContain("sign out and sign in");
  const { text } = refusalFor("admins-only", { hasAccounts: true });
  expect(text).toBe(
    "You aren't an admin of this server. If you were just made one, reload the page.",
  );
});
