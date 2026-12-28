// What is wrong with the built website (website/README.md, "The check"):
// broken links and anchors, a development address, anything loaded from
// another host. Plain functions over the site's files; scripts/website.ts
// reads them and runs this.
//
// The pages are Hugo's output from this repo's own templates, so tags are
// read with a pattern and not with an HTML parser, which would be a
// dependency.

export interface Site {
  /** Where it is served, with a final slash. */
  readonly base: string;
  /** Every file, by its path in the site: `docs/tools/index.html`. */
  readonly files: ReadonlyMap<string, string>;
  /** The repository on GitHub, and the ref that links to its files name. */
  readonly repo: string;
  readonly ref: string;
  /** A file of the repo, "" for a folder, or undefined if it isn't there. */
  readonly repoFile: (path: string) => string | undefined;
}

interface Tag {
  readonly name: string;
  readonly attributes: ReadonlyMap<string, string>;
}

const TAG =
  /<([a-z][a-z0-9-]*)((?:\s+[^\s=>]+(?:=(?:"[^"]*"|[^\s>]*))?)*)\s*>/g;
const ATTRIBUTE = /([^\s=]+)(?:=(?:"([^"]*)"|(\S*)))?/g;
const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#34;": '"',
  "&#39;": "'",
  "&#43;": "+",
};

const decode = (text: string) =>
  text.replace(
    /&(?:amp|lt|gt|quot|#34|#39|#43);/g,
    (one) => ENTITIES[one] ?? one,
  );

/** The tags of a page, without what is inside its scripts. */
export function tagsOf(html: string): Tag[] {
  const markup = html.replace(/(<script\b[^>]*>).*?<\/script>/gs, "$1");
  return [...markup.matchAll(TAG)].map(([, name = "", rest = ""]) => ({
    name,
    attributes: new Map(
      [...rest.matchAll(ATTRIBUTE)].map(
        ([, key = "", quoted, bare]) =>
          [key, decode(quoted ?? bare ?? "")] as const,
      ),
    ),
  }));
}

/** The anchors GitHub gives the headings of a Markdown file. */
export function anchorsOf(markdown: string): Set<string> {
  const prose = markdown.replace(/^```.*?^```/gms, "");
  return new Set(
    [...prose.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading = ""]) =>
      heading
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, "")
        .replace(/\s/g, "-"),
    ),
  );
}

const LOCAL = /^(?:https?:)?\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/;
const NOT_FOUND = "404.html";
const NEEDED = [
  "index.html",
  NOT_FOUND,
  "docs/index.html",
  "sitemap.xml",
  "robots.txt",
  "search.json",
  "social-card.png",
];

/** The page or file at an address of the site, if there is one. */
function fileAt(site: Site, url: URL): string | undefined {
  const path = decodeURIComponent(url.pathname).slice(
    new URL(site.base).pathname.length,
  );
  const file = path === "" || path.endsWith("/") ? `${path}index.html` : path;
  return site.files.has(file) ? file : undefined;
}

const pageUrl = (site: Site, file: string) =>
  site.base + file.replace(/index\.html$/, "");

type Ids = ReadonlyMap<string, ReadonlySet<string>>;

function repoLinkProblem(site: Site, url: URL): string | undefined {
  const [kind = "", ref, ...rest] = url.href
    .slice(site.repo.length + 1)
    .replace(/[?#].*$/, "")
    .split("/");
  if (!["blob", "tree", "edit"].includes(kind)) return undefined;
  // What is edited is always main's.
  if (ref !== (kind === "edit" ? "main" : site.ref)) {
    return `goes to ${ref} on GitHub, not to ${site.ref}`;
  }
  const text = site.repoFile(decodeURIComponent(rest.join("/")));
  if (text === undefined) return "isn't a file of the repo";
  if (url.hash && !anchorsOf(text).has(decodeURIComponent(url.hash.slice(1)))) {
    return "has an anchor its file hasn't";
  }
  return undefined;
}

function linkProblem(
  site: Site,
  ids: Ids,
  page: string,
  href: string,
): string | undefined {
  if (LOCAL.test(href)) return "is a development address";
  if (!URL.canParse(href, pageUrl(site, page))) return "isn't an address";
  const url = new URL(href, pageUrl(site, page));
  if (url.href.startsWith(`${site.repo}/`)) return repoLinkProblem(site, url);
  if (!url.href.startsWith(site.base)) return undefined;
  const file = fileAt(site, url);
  if (file === undefined) return "is a page or file that isn't there";
  const anchor = decodeURIComponent(url.hash.slice(1));
  if (anchor && !ids.get(file)?.has(anchor)) {
    return "has an anchor its page hasn't";
  }
  return undefined;
}

// What the browser loads by itself, by tag. A canonical link isn't loaded.
function loaded({ name, attributes }: Tag): string | undefined {
  if (name === "link") {
    return attributes.get("rel") === "canonical"
      ? undefined
      : attributes.get("href");
  }
  return name === "a" ? undefined : attributes.get("src");
}

function resourceProblem(site: Site, page: string, address: string) {
  if (address.startsWith("data:")) return undefined;
  const url = new URL(address, pageUrl(site, page));
  if (!url.href.startsWith(site.base)) return "is loaded from another host";
  return fileAt(site, url) ? undefined : "is loaded and isn't there";
}

function headProblems(site: Site, page: string, tags: readonly Tag[]) {
  const meta = (key: "name" | "property", value: string) =>
    tags
      .find(
        ({ name, attributes }) =>
          name === "meta" && attributes.get(key) === value,
      )
      ?.attributes.get("content");
  const problems: string[] = [];
  if (!meta("name", "description")) problems.push("has no description");
  if (page === NOT_FOUND) return problems;
  const canonical = tags
    .find(
      ({ name, attributes }) =>
        name === "link" && attributes.get("rel") === "canonical",
    )
    ?.attributes.get("href");
  const own = pageUrl(site, page);
  if (canonical !== own)
    problems.push(`has the canonical address ${canonical}`);
  if (meta("property", "og:url") !== own) problems.push("has another og:url");
  const image = meta("property", "og:image");
  if (!image?.startsWith(site.base) || !fileAt(site, new URL(image))) {
    problems.push(`has an og:image that isn't there: ${image}`);
  }
  return problems;
}

function idsOf(tags: readonly Tag[]): string[] {
  return tags.flatMap(({ attributes }) => attributes.get("id") ?? []);
}

function pageProblems(
  site: Site,
  ids: Ids,
  page: string,
  tags: readonly Tag[],
): string[] {
  const problems = headProblems(site, page, tags);
  const all = idsOf(tags);
  for (const id of new Set(all.filter((id, at) => all.indexOf(id) !== at))) {
    problems.push(`has the id ${id} twice`);
  }
  for (const tag of tags) {
    const href = tag.name === "a" ? tag.attributes.get("href") : undefined;
    const link = href && linkProblem(site, ids, page, href);
    if (link) problems.push(`${href} ${link}`);
    const address = loaded(tag);
    const resource = address && resourceProblem(site, page, address);
    if (resource) problems.push(`${address} ${resource}`);
  }
  return problems;
}

function sitemapProblems(site: Site, pages: readonly string[]): string[] {
  const listed = [
    ...(site.files.get("sitemap.xml") ?? "").matchAll(/<loc>([^<]+)<\/loc>/g),
  ].map(([, address = ""]) => address);
  const own = pages
    .filter((page) => page !== NOT_FOUND)
    .map((page) => pageUrl(site, page));
  return [
    ...own.filter((url) => !listed.includes(url)).map((url) => `lacks ${url}`),
    ...listed.filter((url) => !own.includes(url)).map((url) => `lists ${url}`),
  ].map((problem) => `sitemap.xml ${problem}`);
}

/** All that is wrong with the site, a line each; empty when it is good. */
export function problemsOf(site: Site): string[] {
  const pages = [...site.files.keys()].filter((file) => file.endsWith(".html"));
  const tags = new Map(
    pages.map((page) => [page, tagsOf(site.files.get(page) ?? "")]),
  );
  const ids = new Map(
    [...tags].map(([page, list]) => [page, new Set(idsOf(list))]),
  );
  const styles = [...site.files].filter(([file]) => file.endsWith(".css"));
  return [
    ...NEEDED.filter((file) => !site.files.has(file)).map(
      (file) => `${file} isn't there`,
    ),
    ...[...tags].flatMap(([page, list]) =>
      pageProblems(site, ids, page, list).map((one) => `${page}: ${one}`),
    ),
    ...styles
      .filter(([, css]) =>
        /(?:url\(|@import\s*)["']?(?:https?:)?\/\//.test(css),
      )
      .map(([file]) => `${file} loads something from another host`),
    ...sitemapProblems(site, pages),
    ...(site.files
      .get("robots.txt")
      ?.includes(`Sitemap: ${site.base}sitemap.xml`)
      ? []
      : ["robots.txt doesn't name the sitemap"]),
  ];
}
