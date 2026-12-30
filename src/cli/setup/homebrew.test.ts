import { expect, it } from "vitest";
import { homebrewCommand } from "./homebrew.js";

const KEG = "/opt/homebrew/Cellar/actual-budget-mcp/0.9.1_1";
const FILE = `${KEG}/libexec/dist/cli/setup.js`;
const COMMAND = "/opt/homebrew/opt/actual-budget-mcp/bin/actual-budget-mcp";
const linkedTo = (keg: string) => (path: string) =>
  path === COMMAND ? `${keg}/bin/actual-budget-mcp` : null;

it("names Homebrew's link, which an upgrade keeps", () => {
  expect(homebrewCommand(FILE, linkedTo(KEG))).toBe(COMMAND);
});

it("finds Homebrew wherever it is, as on Linux", () => {
  const prefix = "/home/linuxbrew/.linuxbrew";
  const keg = `${prefix}/Cellar/actual-budget-mcp/0.9.1`;
  const command = `${prefix}/opt/actual-budget-mcp/bin/actual-budget-mcp`;
  expect(
    homebrewCommand(`${keg}/libexec/dist/cli/setup.js`, (path) =>
      path === command ? `${keg}/bin/actual-budget-mcp` : null,
    ),
  ).toBe(command);
});

it("names none when the link isn't to this installation", () => {
  expect(homebrewCommand(FILE, () => null)).toBeNull();
  expect(
    homebrewCommand(FILE, linkedTo(KEG.replace("0.9.1_1", "0.9.2"))),
  ).toBeNull();
});

it("names none for npx, even with Homebrew's Node, or a build", () => {
  for (const file of [
    "/home/user/.npm/_npx/1a2b/node_modules/@carlosrberto/actual-budget-mcp/dist/cli/setup.js",
    "/opt/homebrew/lib/node_modules/@carlosrberto/actual-budget-mcp/dist/cli/setup.js",
    "/home/user/actual-budget-mcp/dist/cli/setup.js",
  ]) {
    expect(homebrewCommand(file, linkedTo(KEG))).toBeNull();
  }
});
