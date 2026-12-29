// The page's one script (decision 0044): the theme someone chose, a switch for
// it, and a button with a copy icon beside each value to copy. The buttons are
// made here and not in the HTML, so that nobody sees one that does nothing:
// without scripts the page follows the system's theme, and there, or where a
// browser has no clipboard for the page (it needs HTTPS, or this computer),
// one click still selects a value.
//
// Text for the browser, served as it is, and run before the page is drawn, so
// that it never shows the other theme first. It asks nothing of the network,
// and the page's policy would refuse it.

export const SCRIPT = `"use strict";
const KEY = "actual-budget-mcp-theme";
const root = document.documentElement;
const system = matchMedia("(prefers-color-scheme: dark)");
const systemTheme = () => (system.matches ? "dark" : "light");
const theme = () => root.dataset.theme ?? systemTheme();
const useTheme = (chosen) => {
  if (chosen === "light" || chosen === "dark") root.dataset.theme = chosen;
  else delete root.dataset.theme;
};
try {
  useTheme(localStorage.getItem(KEY));
} catch {} // no storage: the system's

const ICONS = {
  copy: "M8 7h9v10H8zM5 13H3V3h9v2",
  done: "M4 10.5l4 4 8-9",
  failed: "M5 5l10 10M15 5L5 15",
  theme: "M10 2.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15z",
  half: "M10 2.5a7.5 7.5 0 0 1 0 15z",
};
const iconOf = (...shapes) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("aria-hidden", "true");
  for (const shape of shapes) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", shape);
    svg.append(path);
  }
  return svg;
};

// A choice of what the system already shows is no choice: it is followed again.
const addThemeSwitch = () => {
  const button = document.createElement("button");
  const label = () => {
    const text = "Use the " + (theme() === "dark" ? "light" : "dark") + " theme";
    button.setAttribute("aria-label", text);
    button.title = text;
  };
  button.type = "button";
  button.className = "quiet icon-button theme-switch";
  button.append(iconOf(ICONS.theme, ICONS.half));
  button.addEventListener("click", () => {
    const next = theme() === "dark" ? "light" : "dark";
    const chosen = next === systemTheme() ? null : next;
    try {
      if (chosen === null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, chosen);
    } catch {} // no storage: it lasts for this page
    useTheme(chosen);
    label();
  });
  system.addEventListener("change", label);
  // Chosen in another tab.
  addEventListener("storage", ({ key, newValue }) => {
    if (key !== KEY && key !== null) return;
    useTheme(newValue);
    label();
  });
  label();
  (document.querySelector(".who") ?? document.querySelector("header")).append(button);
};

const addCopyButtons = () => {
  if (!navigator.clipboard) return;
  for (const value of document.querySelectorAll("dd code")) {
    const term = value.closest("dd").previousElementSibling;
    const button = document.createElement("button");
    const row = document.createElement("span");
    const said = document.createElement("span");
    let timer;
    const say = (shape, text) => {
      button.replaceChildren(iconOf(shape));
      said.textContent = text;
      clearTimeout(timer);
      timer = setTimeout(() => {
        button.replaceChildren(iconOf(ICONS.copy));
        said.textContent = "";
      }, 2000);
    };
    button.type = "button";
    button.className = "quiet icon-button";
    button.title = "Copy";
    button.setAttribute("aria-label", "Copy: " + term.textContent);
    button.append(iconOf(ICONS.copy));
    button.addEventListener("click", () => {
      navigator.clipboard.writeText(value.textContent).then(
        () => say(ICONS.done, "Copied"),
        () => say(ICONS.failed, "Not copied"),
      );
    });
    said.className = "copy-said";
    said.setAttribute("role", "status");
    row.className = "copy-row";
    value.replaceWith(row);
    row.append(value, button, said);
  }
};

document.addEventListener("DOMContentLoaded", () => {
  addThemeSwitch();
  addCopyButtons();
});
`;
