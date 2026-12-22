// A browser on the page, for unit tests: keeps its cookies, says where a
// form comes from as every browser does, and sends the token of the form it
// was last shown. A test changes any of that to forge a request.

import type { PageAnswer, PageRequest } from "../transport/pages.js";

export interface Shown {
  readonly status: number;
  readonly headers: PageAnswer["headers"];
  readonly body: string;
  /** Where it was sent on to, if it was. */
  readonly location: string | undefined;
}

type Headers = Readonly<Record<string, string | readonly string[] | undefined>>;

export interface PageBrowser {
  readonly cookies: Map<string, string>;
  /** What happens while the body of a form is on its way. */
  whileSending: (() => unknown) | undefined;
  get(path: string, headers?: Headers): Promise<Shown>;
  /** `fields` as text is the form's body as it is, without the token. */
  post(
    path: string,
    fields?: Readonly<Record<string, string>> | string,
    headers?: Headers,
  ): Promise<Shown>;
  /** The token of the last form seen. */
  formToken(): string;
}

export function pageBrowser(
  answer: (request: PageRequest) => Promise<PageAnswer>,
  origin: string,
): PageBrowser {
  const cookies = new Map<string, string>();
  let token = "";

  const ask = async (
    method: string,
    address: string,
    headers: Headers,
    body = "",
  ): Promise<Shown> => {
    const url = new URL(address, origin);
    const cookie = [...cookies].map(([name, value]) => `${name}=${value}`);
    const all: Headers = {
      host: url.host,
      ...(cookie.length === 0 ? {} : { cookie: cookie.join("; ") }),
      ...headers,
    };
    const given = await answer({
      method,
      path: url.pathname,
      query: url.searchParams,
      headers: Object.fromEntries(
        Object.entries(all).flatMap(([name, value]) =>
          value === undefined
            ? []
            : [[name, typeof value === "string" ? [value] : value]],
        ),
      ),
      readBody: async (max) => {
        await browser.whileSending?.();
        return Buffer.byteLength(body) > max ? null : body;
      },
    });
    for (const set of [given.headers["Set-Cookie"] ?? []].flat()) {
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(set) ?? [];
      if (/; Max-Age=0$/.test(set)) cookies.delete(name);
      else cookies.set(name, value);
    }
    token = /name="form_token" value="([^"]+)"/.exec(given.body)?.[1] ?? token;
    const location = given.headers.Location;
    return {
      ...given,
      location: typeof location === "string" ? location : undefined,
    };
  };

  const browser: PageBrowser = {
    cookies,
    whileSending: undefined,
    get: (path, headers = {}) => ask("GET", path, headers),
    post: (path, fields = {}, headers = {}) =>
      ask(
        "POST",
        path,
        {
          origin,
          "sec-fetch-site": "same-origin",
          "content-type": "application/x-www-form-urlencoded",
          ...headers,
        },
        typeof fields === "string"
          ? fields
          : new URLSearchParams({ form_token: token, ...fields }).toString(),
      ),
    formToken: () => token,
  };
  return browser;
}
