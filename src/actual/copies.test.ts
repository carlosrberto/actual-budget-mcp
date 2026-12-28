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
import { Worker } from "node:worker_threads";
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

/**
 * Keeps writing files into `dir` from another thread for a while, as a
 * write of Actual's library goes on in the thread pool while the main
 * thread removes the copy; resolves once it writes.
 */
async function writingInto(dir: string): Promise<Worker> {
  const writer = new Worker(
    `const { parentPort, workerData: dir } = require("node:worker_threads");
     const { writeFileSync } = require("node:fs");
     // The time counts from the word that it writes: on a slow disk it
     // would else be over first, and the test would wait for ever.
     let until = Infinity;
     for (let i = 0; Date.now() < until; i += 1) {
       try { writeFileSync(dir + "/metadata.json." + (i % 50), "late"); } catch {}
       if (i === 50) {
         until = Date.now() + 100;
         parentPort.postMessage("writing");
       }
     }`,
    { eval: true, workerData: dir },
  );
  await new Promise((resolve) => writer.once("message", resolve));
  return writer;
}

/** A copy, of a dead process, with a file this user may not remove. */
function stuckCopy(): { dir: string; free: () => void } {
  const dir = makeCopyDir(root, DEAD);
  const budget = join(dir, "budget");
  mkdirSync(budget);
  writeFileSync(join(budget, "db.sqlite"), "copy");
  chmodSync(budget, 0o500);
  return { dir, free: () => chmodSync(budget, 0o700) };
}

describe("removeCopyDir", () => {
  it("leaves nothing behind when writes land while it removes", async () => {
    // Several, as one could miss the moment.
    for (let round = 0; round < 5; round += 1) {
      const dir = makeCopyDir(root);
      const budget = join(dir, "budget");
      mkdirSync(budget);
      const writer = await writingInto(budget);
      const ended = new Promise((resolve) => writer.once("exit", resolve));
      const code = removeCopyDir(dir);
      await ended;
      expect(readdirSync(root)).toEqual([]);
      expect(code).toBeNull();
    }
  });

  it("says why it could not, and leaves the marker for a sweep", () => {
    const { dir, free } = stuckCopy();
    try {
      // Not macOS's ENOTEMPTY, which would be tried again for a second.
      expect(removeCopyDir(dir)).toBe("EACCES");
      expect(readdirSync(dir)).toContain(OWNER_MARKER);
    } finally {
      free();
    }
    expect(sweepStaleCopies(root, { runs: gone })).toBe(1);
    expect(readdirSync(root)).toEqual([]);
  });

  it("puts the marker back when only the directory can't be removed", () => {
    const dir = makeCopyDir(root, DEAD);
    const codes: string[] = [];
    const onLeft = (code: string) => codes.push(code);
    // The marker can go, as `dir` is writable; `dir` can't, as `root` isn't.
    chmodSync(root, 0o500);
    try {
      expect(removeCopyDir(dir)).toBe("EACCES");
      expect(readdirSync(dir)).toEqual([OWNER_MARKER]);
      expect(sweepStaleCopies(root, { runs: gone, onLeft })).toBe(0);
      expect(readdirSync(dir)).toEqual([OWNER_MARKER]);
    } finally {
      chmodSync(root, 0o700);
    }
    expect(codes).toEqual(["EACCES"]);
    expect(sweepStaleCopies(root, { runs: gone })).toBe(1);
    expect(readdirSync(root)).toEqual([]);
  });

  it("has nothing to do for one that is gone", () => {
    expect(removeCopyDir(join(root, "missing"))).toBeNull();
  });
});

describe("sweepStaleCopies", () => {
  it("tells of a copy it could not remove, and doesn't count it", () => {
    const { dir, free } = stuckCopy();
    const left: string[][] = [];
    try {
      const onLeft = (...told: string[]) => left.push(told);
      expect(sweepStaleCopies(root, { runs: gone, onLeft })).toBe(0);
    } finally {
      free();
    }
    expect(left).toEqual([["EACCES", dir]]);
  });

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
