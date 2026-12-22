// Which URLs OAuth may be spoken over: https, or plain http to this very
// machine, for trying it out. The MCP specification (2026-07-28,
// Authorization Security Considerations, Communication Security) asks for
// https on every endpoint of the provider.

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The URL, or null when it isn't one, isn't secure, or holds a credential or a fragment. */
export function secureUrl(value: string): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const secure =
    url.protocol === "https:" ||
    (url.protocol === "http:" && LOOPBACK.has(url.hostname));
  const bare =
    url.username === "" && url.password === "" && !value.includes("#");
  return secure && bare ? url : null;
}
