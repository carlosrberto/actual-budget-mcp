// The private temporary directories the adapter keeps a budget's local
// copy in, and the sweep that removes the ones a dead run of this
// server left behind. A copy is one person's whole budget, decrypted:
// it must not outlive the read that made it.
//
// A copy's directory is made by `mkdtemp` (mode 0700, so owner-only)
// under the temp root, named with a fixed prefix, and holds a marker
// file naming the process that made it. A normal close or a signal
// removes it; a crash or SIGKILL can't, so each start sweeps. The
// sweep removes a directory only when every sign says this server made
// it and its maker is gone: the prefix, a real directory (not a link),
// owned by this user, mode 0700, a readable marker, and a pid that is
// not this process and no longer runs. Another server still running
// (a second client session, say) keeps its copy. A directory without
// a marker is left alone: nothing proves it is this server's. So a
// removal takes the marker last, and puts it back if the directory stays:
// the next sweep still knows a copy whose removal failed or was killed.
// Two cases escape it: a kill in the few system calls between taking the
// marker and removing the directory, and a marker that can't be written
// back (a full disk). Such a directory stays, unmarked; the budget is gone
// from it by then, and only what a late write left can be in it.

import {
  accessSync,
  constants,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export const COPY_PREFIX = "actual-budget-mcp-";
export const OWNER_MARKER = ".actual-budget-mcp-owner";

/** Makes a copy's directory under `root`, marked as `pid`'s. */
export function makeCopyDir(root: string, pid: number = process.pid): string {
  const dir = mkdtempSync(join(root, COPY_PREFIX));
  writeFileSync(join(dir, OWNER_MARKER), JSON.stringify({ pid }), {
    mode: 0o600,
  });
  return dir;
}

/**
 * What a removal fails with when something is written into the directory
 * meanwhile: worth another try. Any other failure would only repeat.
 */
const RACED = new Set(["ENOTEMPTY", "EEXIST", "ENOENT", "EBUSY"]);
/**
 * Shorter than the 2 s a worker asked to end gets before SIGKILL, by
 * default (`stopGraceMs` in principals/worker-source.ts).
 */
const REMOVE_WITHIN_MS = 1000;
const REMOVE_PAUSE_MS = 5;

/**
 * Removes a copy's directory, synchronously; returns null once it is gone,
 * or the system's code (`ENOTEMPTY`) for why it isn't. A source's `dispose`
 * calls it for a process that exits in the same tick. A failed open, a
 * reader's own close and a list of budgets call it and then answer, so there
 * a removal that has to try again holds up the answer.
 *
 * A write Actual's library had started already goes on, in Node's thread pool:
 * `_applyMessages` calls `savePrefs` without awaiting it, and
 * `atomicWriteFile` makes a temporary file beside `metadata.json` and
 * renames it (@actual-app/api 26.12.0, dist/index.js). One that lands after
 * `rmSync` listed the directory fails it with ENOTEMPTY. Each step of such
 * a write needs a turn of the event loop to start the next, and this gives
 * none, so only what was under way can land, and trying again ends it. Once the
 * directory is gone, nothing in the library makes it again. A failure that
 * trying again can't mend, as a missing permission, is returned at once.
 */
export function removeCopyDir(dir: string): string | null {
  const deadline = performance.now() + REMOVE_WITHIN_MS;
  for (;;) {
    const code = tryRemove(dir);
    if (code === null || !RACED.has(code) || performance.now() > deadline) {
      return code;
    }
    pause(REMOVE_PAUSE_MS);
  }
}

/** One try: everything else first, then the marker and the directory. */
function tryRemove(dir: string): string | null {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (error) {
    const code = codeOf(error);
    return code === "ENOENT" ? null : code;
  }
  const marker = join(dir, OWNER_MARKER);
  let owner: Buffer | undefined;
  try {
    for (const name of names) {
      if (name !== OWNER_MARKER) {
        rmSync(join(dir, name), { recursive: true, force: true });
      }
    }
    if (names.includes(OWNER_MARKER)) {
      owner = readFileSync(marker);
      rmSync(marker, { force: true });
    }
    rmdirSync(dir);
    return null;
  } catch (error) {
    if (owner !== undefined) putBack(marker, owner);
    const code = codeOf(error);
    return code === "ENOTEMPTY" ? (refusalIn(dir) ?? code) : code;
  }
}

/**
 * The code (`EACCES`) of a directory at or under `dir` that this process may
 * not list or take entries out of, or null. On macOS `rmSync` fails with
 * ENOTEMPTY for one, as it does when a write lands; only the second is worth
 * another try.
 */
function refusalIn(dir: string): string | null {
  try {
    accessSync(dir, constants.R_OK | constants.W_OK | constants.X_OK);
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const code = refusalIn(join(dir, entry.name));
      if (code !== null) return code;
    }
    return null;
  } catch (error) {
    const code = codeOf(error);
    // Gone meanwhile: nothing refused it.
    return code === "ENOENT" ? null : code;
  }
}

/**
 * Marks again a directory that stayed, so that a sweep still knows it. If
 * this fails too, no sweep will: see the top of this file.
 */
function putBack(marker: string, owner: Buffer): void {
  try {
    writeFileSync(marker, owner, { mode: 0o600 });
  } catch {
    // The removal's own failure is what gets reported.
  }
}

/** A system error's code, never its message, which has the path. */
function codeOf(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return typeof code === "string" ? code : "unknown";
}

/** Waits without giving the event loop a turn. */
function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Whether a process runs: signal 0 tests for it without sending one. */
export function processRuns(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it runs, as another user.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export interface SweepOptions {
  readonly runs?: (pid: number) => boolean;
  readonly uid?: number;
  readonly selfPid?: number;
  /**
   * Told of each stale copy that could not be removed: the system's code,
   * and its directory, to tell copies apart. A path is never logged.
   */
  readonly onLeft?: (code: string, dir: string) => void;
}

/** Removes the copies dead runs of this server left under `root`; returns how many went. */
export function sweepStaleCopies(
  root: string,
  options: SweepOptions = {},
): number {
  const runs = options.runs ?? processRuns;
  const uid = options.uid ?? process.getuid?.();
  const selfPid = options.selfPid ?? process.pid;
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    if (!name.startsWith(COPY_PREFIX)) continue;
    const dir = join(root, name);
    const owner = staleOwner(dir, uid);
    if (owner === null || owner === selfPid || runs(owner)) continue;
    // Once is enough: nobody writes there any more, and waiting here would
    // hold up everyone the main process serves.
    const code = tryRemove(dir);
    if (code === null) removed += 1;
    // ENOENT: another server's sweep is removing the same one.
    else if (code !== "ENOENT") options.onLeft?.(code, dir);
  }
  return removed;
}

/** The pid in a copy directory's marker, or null if it isn't one of ours. */
function staleOwner(dir: string, uid: number | undefined): number | null {
  try {
    const stat = lstatSync(dir);
    if (!stat.isDirectory()) return null;
    if (uid !== undefined && stat.uid !== uid) return null;
    if ((stat.mode & 0o777) !== 0o700) return null;
    const marker = JSON.parse(
      readFileSync(join(dir, OWNER_MARKER), "utf8"),
    ) as { pid?: unknown };
    return typeof marker.pid === "number" &&
      Number.isSafeInteger(marker.pid) &&
      marker.pid > 0
      ? marker.pid
      : null;
  } catch {
    return null;
  }
}
