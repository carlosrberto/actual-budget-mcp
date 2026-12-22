// Where the HTTP transport answers. On their own, so what only needs a
// path (the configuration, the `health` command, run every few seconds
// in a container) doesn't load the MCP SDK for it.

/** The one path that speaks MCP. */
export const MCP_PATH = "/mcp";

/**
 * Says that the server answers, and nothing else: not whether the tokens
 * file or anyone's Actual works, which a restart wouldn't fix.
 */
export const HEALTH_PATH = "/health";
