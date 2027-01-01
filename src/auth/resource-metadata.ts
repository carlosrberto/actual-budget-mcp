// What this server says of itself as what tokens are for (RFC 9728): a 401
// names its address, and it names who makes the tokens. For any mode where
// people sign in.

/** RFC 9728, section 3.1: this goes between the address's host and its path. */
const PREFIX = "/.well-known/oauth-protected-resource";

export interface ResourceMetadata {
  /** Where it is, as this server is asked for it. */
  readonly path: string;
  /** The same as a client is told it. */
  readonly url: string;
  readonly document: Readonly<Record<string, unknown>>;
}

export function resourceMetadata(given: {
  readonly publicUrl: string;
  /** Who makes the tokens. */
  readonly issuer: string;
  readonly scopes: readonly string[];
}): ResourceMetadata {
  const { publicUrl, issuer, scopes } = given;
  const { origin, pathname } = new URL(publicUrl);
  const path = `${PREFIX}${pathname}`;
  return {
    path,
    url: `${origin}${path}`,
    document: {
      resource: publicUrl,
      // Shown to whoever signs in (RFC 9728, section 2).
      resource_name: "Actual Budget MCP server",
      authorization_servers: [issuer],
      scopes_supported: scopes,
      bearer_methods_supported: ["header"],
    },
  };
}
