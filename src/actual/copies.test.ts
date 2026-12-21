// The budget copies' directories and the startup sweep, on a real
// temporary directory: only what this server made, for a process that
// is gone, is removed.

import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  COPY_PREFIX,
  makeCopyDir,
  OWNER_MARKER,
  processRuns,
  removeCopyDir,
  sweepStaleCopies,
} from "./copies.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "copies-test-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const DEAD = 999_999_99;
const gone = () => false;

describe("makeCopyDir", () => {
  it("makes an owner-only directory with the prefix, marked with the pid", () => {
    const dir = makeCopyDir(root, 1234);
    expect(dir.startsWith(join(root, COPY_PREFIX))).toBe(true);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(readdirSync(dir)).toEqual([OWNER_MARKER]);
    removeCopyDir(dir);
    expect(existsSync(dir)).toBe(false);
  });
});

describe("sweepStaleCopies", () => {
  it("removes a copy whose maker is gone, with what is inside it", () => {
    const dir = makeCopyDir(root, DEAD);
    mkdirSync(join(dir, "budget"));
    writeFileSync(join(dir, "budget", "db.sqlite"), "copy");
    expect(sweepStaleCopies(root, { runs: gone })).toBe(1);
    expect(readdirSync(root)).toEqual([]);
  });

  it("keeps a copy whose maker still runs, and this process's own", () => {
    makeCopyDir(root, DEAD);
    makeCopyDir(root, process.pid);
    expect(sweepStaleCopies(root, { runs: () => true })).toBe(0);
    expect(sweepStaleCopies(root, { runs: (pid) => pid !== DEAD })).toBe(1);
    expect(readdirSync(root)).toHaveLength(1);
  });

  it("keeps whatever doesn't prove it is this server's", () => {
    // Another name.
    const other = join(root, "something-else");
    mkdirSync(other, { mode: 0o700 });
    writeFileSync(join(other, OWNER_MARKER), JSON.stringify({ pid: DEAD }));
    // The prefix, but no marker.
    mkdirSync(join(root, `${COPY_PREFIX}nomark`), { mode: 0o700 });
    // The prefix and a marker, but not owner-only.
    const open = makeCopyDir(root, DEAD);
    chmodSync(open, 0o755);
    // A marker that isn't a pid.
    const bad = makeCopyDir(root, DEAD);
    writeFileSync(join(bad, OWNER_MARKER), "not json");
    // A link with the prefix, to a marked directory elsewhere.
    const target = makeCopyDir(mkdtempSync(join(root, "elsewhere-")), DEAD);
    symlinkSync(target, join(root, `${COPY_PREFIX}link`));
    // A file with the prefix.
    writeFileSync(join(root, `${COPY_PREFIX}file`), "x");

    const before = readdirSync(root).sort();
    expect(sweepStaleCopies(root, { runs: gone })).toBe(0);
    expect(readdirSync(root).sort()).toEqual(before);
    expect(existsSync(target)).toBe(true);
  });

  it("keeps a copy made by another user", () => {
    makeCopyDir(root, DEAD);
    const uid = (process.getuid?.() ?? 0) + 1;
    expect(sweepStaleCopies(root, { runs: gone, uid })).toBe(0);
  });

  it("does nothing when the root doesn't exist", () => {
    expect(sweepStaleCopies(join(root, "missing"), { runs: gone })).toBe(0);
  });
});

describe("processRuns", () => {
  it("knows this process runs and an unused pid doesn't", () => {
    expect(processRuns(process.pid)).toBe(true);
    expect(processRuns(DEAD)).toBe(false);
  });
});
