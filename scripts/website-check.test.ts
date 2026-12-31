import { describe, expect, it } from "vitest";
import {
  anchorsOf,
  linksOf,
  POLICY,
  problemsOf,
  type Site,
  tagsOf,
} from "./website-check.js";

const BASE = "https://docs.example.com/";
const REPO = "https://github.com/example/server";

const page = (path: string, body: string) => `<!doctype html><html><head>
  <meta http-equiv=Content-Security-Policy content="${POLICY}">
  <title>A page</title><meta name=description content="A page.">
  <link rel=canonical href=${BASE}${path}>
  <meta property="og:url" content="${BASE}${path}">
  <meta property="og:image" content="${BASE}social-card.png">
  </head><body>${body}</body></html>`;

/** A good site, with `body` in its page about the tools. */
function site(body = "", change: Record<string, string | null> = {}): Site {
  const files: Record<string, string | null> = {
    "index.html": page("", ""),
    "docs/index.html": page("docs/", '<h2 id="every-page">Every page</h2>'),
    "docs/tools/index.html": page("docs/tools/", body),
    "404.html": page("404.html", ""),
    "sitemap.xml": ["", "docs/", "docs/tools/"]
      .map((path) => `<url><loc>${BASE}${path}</loc></url>`)
      .join(""),
    "robots.txt": `Sitemap: ${BASE}sitemap.xml`,
    "search.json": "[]",
    "docs/tools.md": "# Tools\n\n## Here\n",
    "llms.txt": `- [Tools](${BASE}docs/tools.md): what they answer`,
    "social-card.png": "",
    ...change,
  };
  const repo: Record<string, string> = {
    "docs/decisions": "",
    "AGENTS.md": "# Guide\n\n## Layout\n",
  };
  return {
    base: BASE,
    files: new Map(
      Object.entries(files).flatMap(([path, text]) =>
        text === null ? [] : [[path, text] as const],
      ),
    ),
    repo: REPO,
    ref: "v1.2.3",
    repoFile: (path) => repo[path],
  };
}

const at = (problem: string) => [`docs/tools/index.html: ${problem}`];

describe("problemsOf", () => {
  it.each([
    "",
    "<a href=/docs/#every-page>All</a>",
    '<a href="../">All</a>',
    '<h2 id="here">Here</h2><a href=#here>Here</a>',
    "<a href=https://elsewhere.example.org/x#y>Elsewhere</a>",
    `<a href=${REPO}/tree/v1.2.3/docs/decisions>Decisions</a>`,
    `<a href=${REPO}/blob/v1.2.3/AGENTS.md#layout>Layout</a>`,
    `<a href=${REPO}/edit/main/AGENTS.md>Edit</a>`,
    `<a href=${REPO}/issues>Issues</a>`,
    "<pre>curl http://localhost:8080/health</pre>",
  ])("finds nothing wrong with %s", (body) => {
    expect(problemsOf(site(body))).toEqual([]);
  });

  it.each([
    ["/docs/tool/", "is a page or file that isn't there"],
    ["/docs/#every", "has an anchor its page hasn't"],
    ["#nowhere", "has an anchor its page hasn't"],
    ["http://localhost:1313/docs/", "is a development address"],
    [`${REPO}/blob/v1.2.3/docs/gone.md`, "isn't a file of the repo"],
    [`${REPO}/blob/v1.2.3/AGENTS.md#gone`, "has an anchor its file hasn't"],
    [`${REPO}/blob/main/AGENTS.md`, "goes to main on GitHub, not to v1.2.3"],
  ])("finds the link %s", (href, problem) => {
    expect(problemsOf(site(`<a class="x" href="${href}">Link</a>`))).toEqual(
      at(`${href} ${problem}`),
    );
  });

  it("finds what is loaded from another host, or isn't there", () => {
    expect(problemsOf(site("<img src=https://cdn.example.org/a.png>"))).toEqual(
      at("https://cdn.example.org/a.png is loaded from another host"),
    );
    expect(problemsOf(site("<script src=/gone.js></script>"))).toEqual(
      at("/gone.js is loaded and isn't there"),
    );
    const css = "@font-face{src:url(https://fonts.example.org/a.woff2)}";
    expect(problemsOf(site("", { "css/a.css": css }))).toEqual([
      "css/a.css loads something from another host",
    ]);
  });

  it.each([
    "<img srcset='/social-card.png 1x, https://cdn.example.org/a.png 2x'>",
    "<img srcset='https://cdn.example.org/a.png'>",
    "<video poster=//cdn.example.org/a.png></video>",
    "<object data=https://cdn.example.org/a.svg></object>",
    "<svg><use href=https://cdn.example.org/a.svg#b /></svg>",
    "<svg><image xlink:href=https://cdn.example.org/a.png /></svg>",
    "<iframe src=https://cdn.example.org/></iframe>",
  ])("finds what is loaded by %s", (body) => {
    const quoted = body.replaceAll("'", '"');
    expect(problemsOf(site(quoted))).toEqual([
      expect.stringContaining("is loaded from another host"),
    ]);
  });

  it.each([
    '<p style="background:url(https://cdn.example.org/a.png)">x</p>',
    "<p style=background:url(//cdn.example.org/a.png)>x</p>",
    '<p style="background:url(&#34;https://cdn.example.org/a.png&#34;)">x</p>',
    "<style>@import url(https://cdn.example.org/a.css)</style>",
    "<style>@import 'https://cdn.example.org/a.css'</style>",
  ])("finds what is loaded by the style in %s", (body) => {
    expect(problemsOf(site(body))).toEqual([
      "docs/tools/index.html loads something from another host",
    ]);
  });

  it("finds another host's address in a script, but not in vendor/", () => {
    const js = 'fetch("https://api.example.org/a")';
    expect(problemsOf(site("", { "js/main.js": js }))).toEqual([
      "js/main.js has a script with another host's address",
    ]);
    expect(problemsOf(site(`<script>${js}</script>`))).toEqual([
      "docs/tools/index.html has a script with another host's address",
    ]);
    expect(problemsOf(site("", { "vendor/x/x.js": js }))).toEqual([]);
  });

  it.each([
    ["none", ""],
    ["a wider one", POLICY.replace("default-src 'self'", "default-src *")],
    ["one with more at its end", `${POLICY}; script-src *`],
  ])("finds a page without the policy: %s", (_, policy) => {
    const open = page("", "").replace(POLICY, policy);
    expect(problemsOf(site("", { "index.html": open }))).toEqual([
      "index.html: doesn't have the policy to load from this site only",
    ]);
  });

  it("finds an id used twice", () => {
    expect(problemsOf(site("<p id=a></p><p id=a></p>"))).toEqual(
      at("has the id a twice"),
    );
  });

  it("finds a missing file, and a page the sitemap lacks", () => {
    expect(problemsOf(site("", { "search.json": null }))).toEqual([
      "search.json isn't there",
    ]);
    expect(
      problemsOf(site("", { "docs/new/index.html": page("docs/new/", "") })),
    ).toContain(`sitemap.xml lacks ${BASE}docs/new/`);
  });

  it("finds a site built for another address", () => {
    const other = page("", "").replaceAll(BASE, "http://localhost:1313/");
    expect(problemsOf(site("", { "index.html": other }))).toEqual([
      "index.html: has the canonical address http://localhost:1313/",
      "index.html: has another og:url",
      "index.html: has an og:image that isn't there: http://localhost:1313/social-card.png",
    ]);
  });
});

describe("tagsOf", () => {
  it("reads quoted and bare values, and no script's text", () => {
    const [script, link] = tagsOf(
      '<script defer src=/a.js>if (a <b) "<i>"</script><a title="1 &amp; 2 > 0" href=/b/>',
    );
    expect(script?.attributes).toEqual(
      new Map([
        ["defer", ""],
        ["src", "/a.js"],
      ]),
    );
    expect(link?.attributes.get("title")).toBe("1 & 2 > 0");
    expect(link?.attributes.get("href")).toBe("/b/");
  });
});

describe("anchorsOf", () => {
  it("makes GitHub's anchors, and none from code", () => {
    const text = "# `oidc`: a [link](x.md), it's\n\n```sh\n# not one\n```\n";
    expect([...anchorsOf(text)]).toEqual(["oidc-a-link-its"]);
  });
});

describe("the Markdown for AI agents", () => {
  const withDoc = (text: string) =>
    problemsOf(site("", { "docs/tools.md": text }));

  it.each([
    `# Tools\n\n## Here\n\n[Here](#here), [again](${BASE}docs/tools.md#here)`,
    `# Tools\n\n[A page](${BASE}docs/), [a file](${REPO}/blob/v1.2.3/AGENTS.md)`,
    "# Tools\n\n  ```sh\n  echo [a](missing.md)\n  ```\n",
  ])("lets %j be", (text) => {
    expect(withDoc(text)).toEqual([]);
  });

  it.each([
    ["#gone", "has an anchor its page hasn't"],
    [`${BASE}docs/gone.md`, "is a page or file that isn't there"],
    ["http://localhost:1313/docs/", "is a development address"],
    [`${REPO}/blob/main/AGENTS.md`, "goes to main on GitHub, not to v1.2.3"],
  ])("finds the link %s", (href, problem) => {
    expect(withDoc(`# Tools\n\n[A link](${href})`)).toEqual([
      `docs/tools.md: ${href} ${problem}`,
    ]);
  });

  it("finds a doc without its Markdown, and one llms.txt doesn't list", () => {
    expect(problemsOf(site("", { "docs/tools.md": null }))).toContain(
      "docs/tools.md isn't there",
    );
    expect(problemsOf(site("", { "llms.txt": "# Docs" }))).toEqual([
      "llms.txt lacks docs/tools.md",
    ]);
  });

  it("reads links outside code blocks only", () => {
    expect(linksOf("[a](b.md)\n```\n[c](d.md)\n```\n[e](#f)")).toEqual([
      "b.md",
      "#f",
    ]);
  });
});
