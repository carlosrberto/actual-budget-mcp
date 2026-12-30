// The script as the tap runs it, with a `curl` of the test's own.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("formula.sh", import.meta.url));
const ARCHIVE = "an archive\n";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "formula-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** Runs it with a `curl` that keeps its arguments, then does `answer`. */
function formula(answer: string, ...args: string[]) {
  const curl = join(folder, "curl");
  writeFileSync(
    curl,
    `#!/bin/bash
printf '%s\\n' "$@" >"${folder}/asked"
while [[ $1 != --output ]]; do shift; done
${answer}
`,
  );
  chmodSync(curl, 0o755);
  // By itself, as the tap does: it must be executable.
  return spawnSync(SCRIPT, args, {
    env: { PATH: `${folder}:/usr/bin:/bin`, TMPDIR: folder },
    encoding: "utf8",
  });
}
const DOWNLOADS = `printf '%s' "${ARCHIVE}" >"$2"`;

it("names the release's archive and its checksum", () => {
  const { status, stdout, stderr } = formula(DOWNLOADS, "v1.20.3");
  expect([status, stderr]).toEqual([0, ""]);
  const url =
    "https://github.com/carlosrberto/actual-budget-mcp/releases/download/v1.20.3/actual-budget-mcp-1.20.3.tar.gz";
  expect(readFileSync(join(folder, "asked"), "utf8").split("\n")).toContain(
    url,
  );
  expect(stdout).toContain(`  url "${url}"\n`);
  const sha256 = createHash("sha256").update(ARCHIVE).digest("hex");
  expect(stdout).toContain(`  sha256 "${sha256}"\n`);
  expect(stdout).toMatch(/\nclass ActualBudgetMcp < Formula\n/);
  expect(stdout).not.toMatch(/@[A-Z0-9]+@/);
});

it("starts the server with the Node line package.json asks for", () => {
  // By the name with the version, which doesn't move on to the next line.
  const { engines } = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as { engines: { node: string } };
  const major = /^\^(\d+)\./.exec(engines.node)?.[1];
  const { stdout } = formula(DOWNLOADS, "v1.20.3");
  expect(stdout).toContain(`  depends_on "node@${major}"\n`);
  expect(stdout).toContain(`#{HOMEBREW_PREFIX}/opt/node@${major}/bin/node`);
  // Nowhere another, in its messages and its own test too.
  expect(new Set(stdout.match(/node@\d+/g))).toEqual(
    new Set([`node@${major}`]),
  );
});

it.each([
  [],
  [""],
  ["1.2.3"],
  ["v1.2"],
  ["v1.2.3-rc.1"],
  ["v01.2.3"],
  ['v1.2.3"; x'],
  ["v1.2.3\nv1.2.3"],
])("refuses what isn't a full release's tag: %j", (...args) => {
  const { status, stdout, stderr } = formula(DOWNLOADS, ...args);
  expect([status, stdout]).toEqual([1, ""]);
  expect(stderr).toContain("isn't a full release's tag");
});

it("prints nothing when the archive isn't there", () => {
  const { status, stdout } = formula("exit 22", "v1.2.3");
  expect([status, stdout]).toEqual([22, ""]);
});
