// Which Node versions the server runs on: package.json's `engines`
// (decisions 0002 and 0003), checked at startup. npm only warns on
// `engines`, and on Node 22.12 or 22.13 Actual's SQLite driver crashes
// the process with no message, so the server refuses first, saying why.

/** The supported ranges, as `engines` lists them: `^22.14.0 || ^24.0.0 || ^26.0.0`. */
export const SUPPORTED_NODE = [
  { major: 22, minor: 14 },
  { major: 24, minor: 0 },
  { major: 26, minor: 0 },
] as const;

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

/** The refusal for an unsupported version, or null when it is supported. */
export function nodeVersionProblem(version: string): string | null {
  if (isSupportedNode(version)) return null;
  return `actual-budget-mcp needs Node ${ENGINES_NODE}; this is Node ${version}. On Node 22.12 and 22.13 Actual's SQLite driver crashes without a message (it needs Node-API 10, from 22.14).\n`;
}
