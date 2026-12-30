// The two ways to install, Homebrew and npm, as tabs. In the page they are
// what the docs have, one after the other: a name in bold, then its code
// block. Without scripts they stay so, as on GitHub.
//
// One choice is for every pair of the site, and is kept in the browser.

const WAYS = ["Homebrew", "npm"];
const KEY = "install";

const pairs = [];

/** The code block that `label` names, if it is the name of `way`. */
function blockOf(label, way) {
  if (!label?.matches("p") || label.textContent.trim() !== way) return null;
  if (label.firstElementChild?.tagName !== "STRONG") return null;
  const block = label.nextElementSibling;
  return block?.matches("pre, .highlight") ? block : null;
}

function show(way) {
  for (const { tabs, panels } of pairs) {
    for (const [at, tab] of tabs.entries()) {
      const chosen = WAYS[at] === way;
      tab.setAttribute("aria-selected", String(chosen));
      tab.tabIndex = chosen ? 0 : -1;
      panels[at].hidden = !chosen;
    }
  }
}

/** Shows `way` everywhere, with the tab that was used where it was. */
function choose(way, tab) {
  const before = tab.getBoundingClientRect().top;
  show(way);
  scrollBy({
    top: tab.getBoundingClientRect().top - before,
    behavior: "instant",
  });
  try {
    localStorage.setItem(KEY, way);
  } catch {} // no storage: the choice lasts for this page
}

function onKey(event, tabs) {
  const last = tabs.length - 1;
  const at = tabs.indexOf(event.currentTarget);
  const to = {
    ArrowLeft: at === 0 ? last : at - 1,
    ArrowRight: at === last ? 0 : at + 1,
    Home: 0,
    End: last,
  }[event.key];
  if (to === undefined || event.ctrlKey || event.metaKey || event.altKey) {
    return;
  }
  event.preventDefault();
  choose(WAYS[to], tabs[to]);
  tabs[to].focus({ preventScroll: true });
}

function makeTabs(labels, blocks) {
  const id = `install-${pairs.length + 1}`;
  const list = document.createElement("div");
  list.className = "tab-list";
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", "Way to install");
  const tabs = WAYS.map((way, at) => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.id = `${id}-tab-${at + 1}`;
    tab.textContent = way;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", `${id}-panel-${at + 1}`);
    return tab;
  });
  const panels = blocks.map((_, at) => {
    const panel = document.createElement("div");
    panel.id = `${id}-panel-${at + 1}`;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tabs[at].id);
    return panel;
  });
  for (const tab of tabs) {
    tab.addEventListener("click", () => choose(tab.textContent, tab));
    tab.addEventListener("keydown", (event) => onKey(event, tabs));
  }
  const box = document.createElement("div");
  box.className = "tabs";
  labels[0].before(box);
  list.append(...tabs);
  box.append(list, ...panels);
  for (const [at, panel] of panels.entries()) panel.append(blocks[at]);
  for (const label of labels) label.remove();
  pairs.push({ tabs, panels });
}

/** Before the Copy buttons, which go around each code block. */
export function startTabs() {
  for (const first of document.querySelectorAll(".prose p")) {
    const one = blockOf(first, WAYS[0]);
    const second = one?.nextElementSibling;
    const other = blockOf(second, WAYS[1]);
    if (other) makeTabs([first, second], [one, other]);
  }
  if (pairs.length === 0) return;
  let kept = null;
  try {
    kept = localStorage.getItem(KEY);
  } catch {}
  show(WAYS.includes(kept) ? kept : WAYS[0]);
  // Chosen in another window.
  addEventListener("storage", ({ key, newValue }) => {
    if (key === KEY && WAYS.includes(newValue)) show(newValue);
  });
}
