// What `setup` keeps, in `~/.config/actual-budget-mcp`: the principals file,
// and each secret in a file of its own in `secrets/`, which only this user
// can read.
//
// A new secret always gets a new file. The principals file is what names
// them, and it is replaced whole (../locked-file.ts): until then nothing has
// changed, whatever fails, and only then is a file it no longer names removed.

import {
  chmodSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, sep } from "node:path";
import {
  type Principal,
  type PrincipalBudget,
  PrincipalMapError,
  type SecretRef,
} from "../../principals/map.js";
import { secretOf } from "../../principals/secret.js";
import { FileLockedError, lockedFile } from "../locked-file.js";
import { secretFiles, usersOf, withBudgets } from "./principals-text.js";

export type Stored =
  | { readonly kind: "none" }
  /** There is a file that the server wouldn't take, or that can't be read. */
  | { readonly kind: "invalid"; readonly problem: string }
  | { readonly kind: "users"; readonly users: readonly Principal[] };

export interface Store {
  readonly principalsFile: string;
  read(): Stored;
  /** A secret's text, or null when its file can't be read. */
  secret(
    ref: SecretRef,
    kind: "api key" | "encryption password",
  ): string | null;
  /**
   * Replaces a user's budgets, putting each secret given as a value in a
   * file. Throws a NotSavedError, with nothing changed.
   */
  save(id: string, budgets: readonly PrincipalBudget[]): void;
}

/** The message says why, for the user. */
export class NotSavedError extends Error {
  override readonly name = "NotSavedError";
}

const codeOf = (thrown: unknown) =>
  (thrown as NodeJS.ErrnoException | undefined)?.code;

/** Without links; the path itself when nothing is there. */
function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

const readSecret = (path: string) => readFileSync(path, "utf8");

export function setupStore(home: string): Store {
  const principalsFile = join(
    home,
    ".config",
    "actual-budget-mcp",
    "principals.json",
  );
  const folder = dirname(principalsFile);
  const secrets = join(folder, "secrets");
  /** What the last read or save left there: an edit starts from it. */
  let seen: string | null = null;

  /** Puts a secret in the first free of `name`, `name-2`, ... */
  const writeSecret = (name: string, text: string): string => {
    for (let count = 1; ; count += 1) {
      const path = join(secrets, count === 1 ? name : `${name}-${count}`);
      try {
        // On the disk before the principals file names it.
        writeFileSync(path, text, { mode: 0o600, flag: "wx", flush: true });
        return path;
      } catch (thrown) {
        if (codeOf(thrown) === "EEXIST") continue;
        // A full disk can leave the start of it.
        rmSync(path, { force: true });
        throw thrown;
      }
    }
  };

  const save = (id: string, budgets: readonly PrincipalBudget[]) => {
    for (const dir of [folder, secrets]) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      // One that was there may be open to others.
      chmodSync(dir, 0o700);
    }
    const made: string[] = [];
    const inFile = (ref: SecretRef, name: string): SecretRef => {
      if ("file" in ref) return ref;
      const file = writeSecret(`${id}-${name}`, ref.value);
      made.push(file);
      return { file };
    };
    const before = seen;
    let after = "";
    try {
      const stored = budgets.map(({ apiKey, encryptionPassword, ...rest }) => ({
        ...rest,
        apiKey: inFile(apiKey, "actual-key"),
        ...(encryptionPassword === undefined
          ? {}
          : {
              encryptionPassword: inFile(
                encryptionPassword,
                "encryption-password",
              ),
            }),
      }));
      lockedFile(target()).update((text) => {
        if (text !== before) {
          throw new NotSavedError(
            "Something else changed the file meanwhile, so nothing was saved. Run setup again.",
          );
        }
        after = withBudgets(text, id, stored, folder);
        return after;
      });
    } catch (thrown) {
      for (const path of made) rmSync(path, { force: true });
      throw thrown;
    }
    seen = after;
    removeUnnamed(before, after);
  };

  const whyNot = (thrown: unknown): string => {
    if (thrown instanceof FileLockedError) {
      return `Another change is under way, so nothing was saved. If none is, remove ${target()}.lock and run setup again.`;
    }
    return thrown instanceof PrincipalMapError
      ? `Nothing was saved, as the server wouldn't take it. ${thrown.message}`
      : `Nothing was saved: ${folder} can't be written to (${codeOf(thrown) ?? "unknown error"}).`;
  };

  /** The file itself, when the one there is a link to it. */
  const target = () => realPath(principalsFile);

  /** Only from `secrets/`: a file kept elsewhere isn't setup's to remove. */
  const removeUnnamed = (before: string | null, after: string) => {
    if (before === null) return;
    // Another user may name the same file by another path.
    const named = new Set(
      [...secretFiles(usersOf(after, folder))].map(realPath),
    );
    for (const path of secretFiles(usersOf(before, folder))) {
      if (named.has(realPath(path)) || !path.startsWith(secrets + sep))
        continue;
      try {
        rmSync(path, { force: true });
      } catch {
        // Saved all the same, and nothing reads that file any more.
      }
    }
  };

  return {
    principalsFile,
    read() {
      try {
        seen = readFileSync(principalsFile, "utf8");
        return { kind: "users", users: usersOf(seen, folder) };
      } catch (thrown) {
        if (codeOf(thrown) === "ENOENT") {
          seen = null;
          return { kind: "none" };
        }
        return {
          kind: "invalid",
          problem:
            thrown instanceof PrincipalMapError
              ? thrown.message
              : `It can't be read (${codeOf(thrown) ?? "unknown error"}).`,
        };
      }
    },
    secret(ref, kind) {
      try {
        return secretOf(ref, kind, readSecret);
      } catch {
        return null;
      }
    },
    save(id, budgets) {
      try {
        save(id, budgets);
      } catch (thrown) {
        if (thrown instanceof NotSavedError) throw thrown;
        throw new NotSavedError(whyNot(thrown), { cause: thrown });
      }
    },
  };
}
