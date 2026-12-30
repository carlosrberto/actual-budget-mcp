// Whether this very installation is Homebrew's, and the command an app should
// start it by: one that is still there after `brew upgrade`.
//
// A formula's files are in a folder per version (`<prefix>/Cellar/<formula>/
// <version>`), removed at the next upgrade. `<prefix>/opt/<formula>` is
// Homebrew's link to the one there is (https://docs.brew.sh/Formula-Cookbook,
// `opt_prefix`). Not `<prefix>/bin`: that link goes with `brew unlink`, and
// with Homebrew's Node, `npm install --global` puts its commands there too.

const FORMULA = "actual-budget-mcp";
const INSTALLED = new RegExp(`^(.*)/Cellar/${FORMULA}/[^/]+/`);

/**
 * The command, or null when `file`, one of this program's own with its links
 * resolved, isn't in the installation Homebrew links to. `realPath` gives null
 * for a path that isn't there.
 */
export function homebrewCommand(
  file: string,
  realPath: (path: string) => string | null,
): string | null {
  const [keg, prefix] = INSTALLED.exec(file) ?? [];
  if (keg === undefined) return null;
  const command = `${prefix}/opt/${FORMULA}/bin/${FORMULA}`;
  return realPath(command) === `${keg}bin/${FORMULA}` ? command : null;
}
