// A browser as far as the page needs one: it follows links and redirects,
// fills in forms, keeps cookies by their `Secure`, `Path`, `Max-Age` and
// `SameSite`, and says where a request comes from (`Origin`,
// `Sec-Fetch-Site`), as browsers do. From RFC 6265bis (sections 5.6 and
// 5.8) and the Fetch Metadata and Fetch specifications.
//
// Two ports of one name are one site to a browser, so a test that means two
// sites uses `localhost` for one and `127.0.0.1` for the other.

export interface Page {
  readonly url: URL;
  readonly status: number;
  readonly headers: Headers;
  readonly html: string;
}

interface Cookie {
  readonly value: string;
  readonly path: string;
  readonly sameSite: string;
}

/** More than any sign-in here has. */
const MAX_REDIRECTS = 12;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export class Browser {
  /** By host and port, unlike a real one's, so two servers' don't mix. */
  readonly #cookies = new Map<string, Map<string, Cookie>>();
  /** Every page and every `Set-Cookie` seen, to look for secrets in. */
  readonly seen: string[] = [];
  #page: Page | undefined;

  get page(): Page {
    if (this.#page === undefined) throw new Error("No page is open");
    return this.#page;
  }

  cookiesOf(url: string): ReadonlyMap<string, string> {
    const jar = this.#cookies.get(new URL(url).host) ?? new Map();
    return new Map([...jar].map(([name, { value }]) => [name, value]));
  }

  /** Types an address: nobody sent it there. */
  open(url: string): Promise<Page> {
    return this.#go(new URL(url), null);
  }

  /** Follows the link with this text. */
  follow(text: string): Promise<Page> {
    for (const [, tag = "", inside = ""] of this.page.html.matchAll(
      /<a\b([^>]*)>([\s\S]*?)<\/a>/gi,
    )) {
      if (inside.trim() !== text) continue;
      const to = new URL(attribute(tag, "href") ?? "", this.page.url);
      return this.#go(to, this.page.url);
    }
    throw new Error(`No link says "${text}" at ${this.page.url.pathname}`);
  }

  /**
   * Sends the form whose action ends in `action` (the first one, when it
   * is left out), with what is in it already and `fields`.
   */
  submit(
    fields: Readonly<Record<string, string>> = {},
    action = "",
    where: (form: string) => boolean = () => true,
  ): Promise<Page> {
    const forms = this.forms().filter(
      (form) =>
        (attribute(form, "action") ?? "").endsWith(action) && where(form),
    );
    const [form] = forms;
    if (form === undefined) {
      throw new Error(
        `No form for "${action}" at ${this.page.url.pathname} (${this.page.status})`,
      );
    }
    const to = new URL(attribute(form, "action") ?? "", this.page.url);
    const body = new URLSearchParams();
    for (const [input] of form.matchAll(/<input\b[^>]*>/gi)) {
      const name = attribute(input, "name");
      const type = attribute(input, "type") ?? "text";
      if (name === undefined || (type === "radio" && !/\schecked/i.test(input)))
        continue;
      body.set(name, attribute(input, "value") ?? "");
    }
    for (const [name, value] of Object.entries(fields)) body.set(name, value);
    return this.#go(to, this.page.url, body, formActionOf(this.page));
  }

  forms(): string[] {
    return this.page.html.match(/<form\b[\s\S]*?<\/form>/gi) ?? [];
  }

  async #go(
    to: URL,
    from: URL | null,
    form?: URLSearchParams,
    mayGo: (url: URL) => boolean = () => true,
  ): Promise<Page> {
    let url = to;
    let body = form;
    /** Everything that had a say in this request: who began it, and each redirect. */
    const chain = from === null ? [] : [from];
    for (let step = 0; step < MAX_REDIRECTS; step++) {
      if (!mayGo(url)) {
        throw new Error(`The page's policy stops its form at ${url.origin}`);
      }
      const site = siteOf(chain, url);
      const cookie = this.#sentTo(url, site, body === undefined);
      const response = await fetch(url, {
        redirect: "manual",
        method: body === undefined ? "GET" : "POST",
        headers: {
          "sec-fetch-site": site,
          "sec-fetch-dest": "document",
          ...(cookie === "" ? {} : { cookie }),
          ...(body === undefined || from === null
            ? {}
            : { origin: site === "cross-site" ? "null" : from.origin }),
        },
        ...(body === undefined ? {} : { body }),
      });
      this.#keep(url, response.headers.getSetCookie());
      const html = await response.text();
      this.seen.push(html, ...response.headers.getSetCookie());
      const next = response.headers.get("location");
      if (next === null) {
        this.#page = {
          url,
          status: response.status,
          headers: response.headers,
          html,
        };
        return this.#page;
      }
      chain.push(url);
      url = new URL(next, url);
      this.seen.push(url.href);
      // A 303, and by custom a 302 after a POST, is followed with a GET.
      body = undefined;
    }
    throw new Error("Too many redirects");
  }

  #sentTo(url: URL, site: string, isGet: boolean): string {
    const crossSite = site === "cross-site";
    return [...(this.#cookies.get(url.host) ?? [])]
      .filter(([, { path }]) => isPathIn(path, url.pathname))
      .filter(([, { sameSite }]) => {
        if (!crossSite || sameSite === "none") return true;
        return sameSite === "lax" && isGet;
      })
      .map(([name, { value }]) => `${name}=${value}`)
      .join("; ");
  }

  #keep(url: URL, set: readonly string[]): void {
    const jar = this.#cookies.get(url.host) ?? new Map<string, Cookie>();
    this.#cookies.set(url.host, jar);
    for (const text of set) {
      const [pair = "", ...rest] = text.split(";").map((part) => part.trim());
      const at = pair.indexOf("=");
      const [name, value] = [pair.slice(0, at), pair.slice(at + 1)];
      const attributes = new Map(
        rest.map((part): [string, string] => {
          const [key = "", given = ""] = part.split("=");
          return [key.toLowerCase(), given];
        }),
      );
      const secure = attributes.has("secure");
      // Browsers take this machine for secure, over http too.
      if (secure && url.protocol !== "https:" && !LOOPBACK.has(url.hostname)) {
        continue;
      }
      const path = attributes.get("path") ?? "";
      if (
        name.startsWith("__Host-") &&
        (!secure || attributes.has("domain") || path !== "/")
      ) {
        continue;
      }
      const over =
        attributes.get("max-age") === "0" ||
        Date.parse(attributes.get("expires") ?? "") <= Date.now();
      if (over) jar.delete(name);
      else {
        jar.set(name, {
          value,
          path: path.startsWith("/")
            ? path
            : url.pathname.replace(/\/[^/]*$/, "") || "/",
          sameSite: (attributes.get("samesite") ?? "lax").toLowerCase(),
        });
      }
    }
  }
}

/**
 * Where a page's form may go, by its policy's `form-action`: also each
 * redirect after it, as Chrome has it (CSP 3, section 6.4.2). Sources here are
 * only `'self'`, `'none'` and origins.
 */
function formActionOf({ headers, url }: Page): (to: URL) => boolean {
  const policy = headers.get("content-security-policy") ?? "";
  const directive = policy
    .split(";")
    .map((text) => text.trim().split(/\s+/))
    .find(([name]) => name === "form-action");
  if (directive === undefined) return () => true;
  const sources = directive.slice(1);
  return ({ origin }) =>
    sources.includes(origin) ||
    (sources.includes("'self'") && origin === url.origin);
}

/** The farthest that anything in the chain is from the address asked for. */
function siteOf(chain: readonly URL[], url: URL): string {
  if (chain.length === 0) return "none";
  if (chain.some((from) => from.hostname !== url.hostname)) return "cross-site";
  return chain.every((from) => from.origin === url.origin)
    ? "same-origin"
    : "same-site";
}

const isPathIn = (path: string, asked: string) =>
  asked === path || asked.startsWith(path.endsWith("/") ? path : `${path}/`);

export function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}="([^"]*)"`, "i")
    .exec(tag)?.[1]
    ?.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replaceAll("&amp;", "&");
}
