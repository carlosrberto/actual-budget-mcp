import { expect, it } from "vitest";
import { PATHS } from "../links.js";
import { appsPage } from "./apps.js";

it("tells two connections of one app apart, by when each was made and renewed", () => {
  const app = (id: string, since: string, lastUsed: string) => ({
    id,
    appName: "Claude",
    returnHost: "claude.ai",
    since: new Date(since),
    lastUsed: new Date(lastUsed),
  });
  const { text } = appsPage(
    { links: PATHS, version: "1.0.0", hasApps: true },
    {
      formToken: "a-token",
      apps: [
        app("one", "2027-01-01T23:37:43Z", "2027-01-02T08:05:00Z"),
        app("two", "2027-01-01T23:40:01Z", "2027-01-01T23:40:01Z"),
      ],
    },
  );

  expect(text).toContain(
    "claude.ai. Connected 2027-01-01 23:37 UTC, last renewed 2027-01-02 08:05 UTC.",
  );
  expect(text).toContain(
    'aria-label="Disconnect Claude, connected 2027-01-01 23:40 UTC"',
  );
});
