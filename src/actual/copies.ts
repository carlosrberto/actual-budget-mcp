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
// a marker is left alone: nothing proves it is this server's.

import {
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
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
 * Removes a copy's directory, synchronously. On a signal, a crash or a
 * failed start, main.ts removes it, logs (synchronously) and exits in
 * the same tick, so Actual's library can't write into it, or make it
 * again, before the process is gone.
 */
export function removeCopyDir(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Best effort; the next start sweeps what is left.
  }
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
}

/** Removes the copies dead runs of this server left under `root`; returns how many. */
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
    removeCopyDir(dir);
    removed += 1;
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
