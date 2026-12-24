// Which Node versions the server runs on: package.json's `engines`
// (decision 0008: one LTS line, the one the image runs), checked at
// startup. npm only warns on `engines`, and on an older Node Actual's
// SQLite driver can crash the process with no message, so the server
// refuses first, saying why.

/** The supported ranges, as `engines` lists them: `^26.0.0`. */
export const SUPPORTED_NODE = [{ major: 26, minor: 0 }] as const;

export const ENGINES_NODE = SUPPORTED_NODE.map(
  ({ major, minor }) => `^${major}.${minor}.0`,
).join(" || ");

/** Whether a Node version (as in `process.versions.node`) is supported. */
export function isSupportedNode(version: string): boolean {
  const match = /^(\d+)\.(\d+)\.\d+/.exec(version);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return SUPPORTED_NODE.some(
    (range) => range.major === major && minor >= range.minor,
  );
}

const HELP =
  "https://github.com/carlosrberto/actual-budget-mcp/blob/main/docs/install.md";

/** The refusal for an unsupported version, or null when it is supported. */
export function nodeVersionProblem(version: string): string | null {
  if (isSupportedNode(version)) return null;
  return `actual-budget-mcp needs Node ${ENGINES_NODE}; this is Node ${version}. Install it beside yours, for example with a Node version manager, and start the server with that one, or with its npx: ${HELP}\n`;
}
