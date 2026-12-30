// Which files of the archive Homebrew installs nothing can use (decision
// 0049). Worked out from what is there, not from a list of names: a list
// would go stale with an update, and nobody would see it.
//
// A package goes when no JavaScript that stays has its name in quotes: Node
// can't load what is never named. It also keeps code that never runs, about
// half of what stays: a name in a comment, or in Actual's file for browsers, is
// enough. HyperFormula and date-fns stay so, though Actual's file for Node has
// its own copy of both.
//
// Every package that goes leaves its licence and its package.json: Actual's
// file for Node has code of theirs.

/** A path in the archive, with `/` between folders. */
type Path = string;

/** The innermost package a path is in: its folder, and its name. */
const PACKAGE = /^((?:.*\/)?node_modules\/((?:@[^/]+\/)?[^/]+))\//;
const JAVASCRIPT = /\.[cm]?js$/;
/** `"name"` or `"name/a/path"`, in any of the three quotes. */
const NAMED = /["'`]((?:@[\w.-]+\/)?[\w.-]+)(?:\/[^"'`\s]*)?["'`]/g;
/** And the package.json, which names it. */
const LICENCE =
  /\/(?:package\.json|(?:licen[cs]e|copying|notice)[^/]*|[^/]+[.-]licen[cs]e(?:\.\w+)?)$/i;

/** What Node never loads, whatever the package. */
const NEVER_LOADED: readonly RegExp[] = [
  // Read only by debuggers, and by type checkers.
  /\.map$/,
  /\.d\.[cm]?ts$/,
  /\.tsbuildinfo$/,
  // better-sqlite3 has a binary for each system. These are the systems
  // Homebrew doesn't run on.
  /\/better-sqlite3\/prebuilds\/(?:win32|linuxmusl)-/,
  // Its source in C, to build one that isn't there. Nothing builds it here.
  /\/better-sqlite3\/(?:deps|src)\//,
  // The package manager's own notes, with paths of the computer that built it,
  // and links to commands of the dependencies.
  /^node_modules\/\./,
];

/** The names of the packages the program can load, straight or through others. */
export function namedPackages(
  files: readonly Path[],
  read: (path: Path) => string,
): Set<string> {
  const nameOf = (path: Path) => PACKAGE.exec(path)?.[2];
  const installed = new Set(files.flatMap((path) => nameOf(path) ?? []));
  const named = new Set<string>();
  // Undefined is the program itself.
  const toRead: (string | undefined)[] = [undefined];
  while (toRead.length > 0) {
    const owner = toRead.pop();
    for (const path of files) {
      if (nameOf(path) !== owner || !JAVASCRIPT.test(path)) continue;
      for (const [, name = ""] of read(path).matchAll(NAMED)) {
        if (!installed.has(name) || named.has(name)) continue;
        named.add(name);
        toRead.push(name);
      }
    }
  }
  return named;
}

/** The files to leave out, of all that were built and installed. */
export function unusedFiles(
  files: readonly Path[],
  read: (path: Path) => string,
): Path[] {
  const named = namedPackages(files, read);
  return files.filter((path) => {
    if (LICENCE.test(path)) return false;
    if (NEVER_LOADED.some((kind) => kind.test(path))) return true;
    const name = PACKAGE.exec(path)?.[2];
    return name !== undefined && !named.has(name);
  });
}
