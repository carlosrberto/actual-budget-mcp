import { describe, expect, it } from "vitest";
import { docsInNoMenu, namesWithoutTabs } from "./website-docs.js";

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

describe("namesWithoutTabs", () => {
  const block = (name: string, code = "a") =>
    `**${name}**\n\n\`\`\`sh\n${code}\n\`\`\`\n`;
  const pair = `${block("Homebrew", "a\n\nb")}\n${block("npm")}`;

  it("is content with pairs, in a list too, and with the names in a text", () => {
    const indented = pair.replace(/^(?=.)/gm, "   ");
    const text = `With **npm** it is so.\n\n${pair}\n1. Do:\n\n${indented}2. Then\n\n${pair}`;
    expect(namesWithoutTabs("a.md", text)).toEqual([]);
  });

  it.each([
    ["one alone", block("npm"), [1]],
    ["the other order", `${block("npm")}\n${block("Homebrew")}`, [1, 7]],
    [
      "words between them",
      `${block("Homebrew")}\nOr:\n\n${block("npm")}`,
      [1, 9],
    ],
    ["no code block", "**Homebrew**\n\nRun it.\n", [1]],
  ])("finds %s", (_, text, lines) => {
    const found = namesWithoutTabs("a.md", text);
    expect(found.map((line) => Number(line.split(/[: ]/)[1]))).toEqual(lines);
  });
});
