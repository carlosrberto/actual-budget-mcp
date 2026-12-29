import { describe, expect, it } from "vitest";
import { docsInNoMenu } from "./website-docs.js";

const MENU = `
# "docs/commented.md" is only talked about
on_github = ["docs/releasing.md"]
[[group]]
page = [{ file = "docs/setup/single-user.md", name = "Single user" }]
`;

describe("docsInNoMenu", () => {
  it("is content with pages, what goes to GitHub, and what isn't a page", () => {
    const docs = [
      "docs/README.md",
      "docs/releasing.md",
      "docs/setup/single-user.md",
      "docs/decisions/0001-a.md",
      "docs/plans/README.md",
      "docs/a.png",
    ];
    expect(docsInNoMenu(docs, MENU)).toEqual([]);
  });

  it.each([
    "docs/new.md",
    "docs/setup/README.md",
    "docs/a/b/c.md",
    "docs/commented.md",
  ])("finds %s", (doc) => {
    expect(docsInNoMenu([doc], MENU)).toEqual([
      `${doc} is in no menu: add it to a group of website/docs.toml, or to its on_github`,
    ]);
  });
});
