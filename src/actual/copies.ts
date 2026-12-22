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
// removal takes the marker last: one that fails, or is killed on the way,
// leaves a directory the next sweep still knows.

import {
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
/** Shorter than a worker asked to end gets before SIGKILL (2 s). */
const REMOVE_WITHIN_MS = 1000;
const REMOVE_PAUSE_MS = 5;

/**
 * Removes a copy's directory, synchronously; returns null once it is gone,
 * or the system's code (`ENOTEMPTY`) for why it isn't. On a signal, a crash or
 * the end of a read, worker.ts removes it and exits in the same tick, so
 * Actual's library can't start another write into it before the process is
 * gone.
 *
 * A write it had started already does go on, in Node's thread pool:
 * `_applyMessages` calls `savePrefs` without awaiting it, and
 * `atomicWriteFile` makes a temporary file beside `metadata.json` and
 * renames it (@actual-app/api 26.12.0, dist/index.js). One that lands after
 * `rmSync` listed the directory fails it with ENOTEMPTY. Each step of such
 * a write needs a turn of the event loop to start the next, and this gives
 * none, so only what was under way can land, and trying again ends it.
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
    return codeOf(error);
  }
}

/** Marks again a directory that stayed, so that a sweep still knows it. */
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
  /** Told the system's code for each stale copy that could not be removed. */
  readonly onLeft?: (code: string) => void;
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
    else options.onLeft?.(code);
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
