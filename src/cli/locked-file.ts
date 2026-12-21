// A small text file changed by one process at a time, and never seen
// half written: the new text goes to `<path>.lock`, created only if it
// isn't there, and is renamed over the file. The lock is taken before
// the file is read, so two changes at once can't lose one of them (a
// revocation lost that way would leave a token working).

import {
  closeSync,
  fchmodSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs";

export interface LockedFile {
  /** The file's text, or null when there is no file. */
  read(): string | null;
  /** Replaces the text with what `change` makes of it; if it throws, nothing changes. */
  update(change: (text: string | null) => string): void;
}

/** Another change is under way, or one was cut short and left its lock. */
export class FileLockedError extends Error {
  override readonly name = "FileLockedError";
}

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException).code;

export function lockedFile(path: string): LockedFile {
  const lock = `${path}.lock`;
  const read = () => {
    try {
      return readFileSync(path, "utf8");
    } catch (error) {
      if (codeOf(error) === "ENOENT") return null;
      throw error;
    }
  };
  /** The file's own permissions, or the owner's only for a new one. */
  const mode = () => {
    try {
      return statSync(path).mode & 0o777;
    } catch {
      return 0o600;
    }
  };
  const take = () => {
    try {
      return openSync(lock, "wx", 0o600);
    } catch (error) {
      if (codeOf(error) === "EEXIST") throw new FileLockedError();
      throw error;
    }
  };
  return {
    read,
    update(change) {
      const fd = take();
      try {
        try {
          const data = Buffer.from(change(read()), "utf8");
          for (let at = 0; at < data.length; ) at += writeSync(fd, data, at);
          fchmodSync(fd, mode());
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        renameSync(lock, path);
      } catch (error) {
        rmSync(lock, { force: true });
        throw error;
      }
    },
  };
}
