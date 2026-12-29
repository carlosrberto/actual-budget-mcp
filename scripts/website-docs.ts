// Which docs the website forgot: every Markdown file of docs/, in any folder,
// is in website/docs.toml, as a page or in `on_github`. Hugo can't tell: it
// only sees the files it is given, and its `resources.Match` misses folders.

/** For whoever works on the server, and linked to on GitHub. */
const NOT_PAGES = /^docs\/(?:decisions|plans)\//;
/** The table that has the pages' descriptions, shown at /docs/. */
const INDEX = "docs/README.md";

/** A line for each doc that `menu`, the text of docs.toml, doesn't name. */
export function docsInNoMenu(docs: Iterable<string>, menu: string): string[] {
  const listed = menu.replace(/^\s*#.*$/gm, "");
  return [...docs]
    .filter((doc) => doc.endsWith(".md") && doc !== INDEX)
    .filter((doc) => !NOT_PAGES.test(doc) && !listed.includes(`"${doc}"`))
    .map(
      (doc) =>
        `${doc} is in no menu: add it to a group of website/docs.toml, or to its on_github`,
    );
}
