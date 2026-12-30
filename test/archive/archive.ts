// The archive under test, named by ARCHIVE, and where it is unpacked.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export function archivePath(): string {
  const path = process.env.ARCHIVE;
  if (!path) throw new Error("Set ARCHIVE to the archive to test");
  return resolve(path);
}

/** The paths in the archive, folders not included, with their modes. */
export function archivedFiles(): { mode: string; path: string }[] {
  return execFileSync("tar", ["-tvzf", archivePath()], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .trimEnd()
    .split("\n")
    .filter((line) => !line.startsWith("d"))
    .map((line) => ({
      mode: line.slice(0, 10),
      path: line.slice(line.indexOf(" actual-budget-mcp-") + 1),
    }));
}

/** Unpacks it in a folder of its own, without the archive's one folder. */
export function unpack(): { folder: string; remove(): void } {
  const folder = mkdtempSync(join(tmpdir(), "e2e-archive-"));
  const remove = () => rmSync(folder, { recursive: true, force: true });
  try {
    execFileSync("tar", [
      ...["-xzf", archivePath()],
      ...["-C", folder, "--strip-components", "1"],
    ]);
  } catch (thrown) {
    remove();
    throw thrown;
  }
  return { folder, remove };
}
