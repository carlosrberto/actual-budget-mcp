import { expect, it } from "vitest";
import { lastingNodeDir } from "./node-dir.js";

const CELLAR = "/opt/homebrew/Cellar/node@26/26.13.1_2/bin/node";

it("names Homebrew's link, which an upgrade keeps", () => {
  const links = new Map([["/opt/homebrew/opt/node@26/bin/node", CELLAR]]);
  expect(lastingNodeDir(CELLAR, (path) => links.get(path) ?? null)).toBe(
    "/opt/homebrew/opt/node@26/bin",
  );
});

it("names the folder itself when no link leads to this Node", () => {
  expect(lastingNodeDir(CELLAR, () => null)).toBe(
    "/opt/homebrew/Cellar/node@26/26.13.1_2/bin",
  );
  expect(lastingNodeDir(CELLAR, () => "/another/node")).toContain("Cellar");
  expect(lastingNodeDir("/usr/local/bin/node", () => null)).toBe(
    "/usr/local/bin",
  );
});
