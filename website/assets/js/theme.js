// The header's switch. The page follows the system until it is used; a choice
// of what the system already shows is no choice, so it follows it again.

const root = document.documentElement;
const system = matchMedia("(prefers-color-scheme: dark)");
const systemTheme = () => (system.matches ? "dark" : "light");

/** What the page shows now: "light" or "dark". */
export const theme = () => root.dataset.theme ?? systemTheme();

const listeners = [];
/** Calls `listener` each time the page's theme may have changed. */
export const onTheme = (listener) => listeners.push(listener);
const changed = () => {
  for (const listener of listeners) listener();
};

function set(chosen) {
  if (chosen === "light" || chosen === "dark") root.dataset.theme = chosen;
  else delete root.dataset.theme;
  changed();
}

function save(chosen) {
  try {
    if (chosen === null) localStorage.removeItem("theme");
    else localStorage.setItem("theme", chosen);
  } catch {} // no storage: the choice lasts for this page
}

export function startTheme() {
  const button = document.querySelector(".theme-switch");
  const label = () => {
    const other = theme() === "dark" ? "light" : "dark";
    button.setAttribute("aria-label", `Use the ${other} theme`);
    button.title = `Use the ${other} theme`;
  };
  onTheme(label);
  label();
  button.hidden = false;
  button.addEventListener("click", () => {
    const next = theme() === "dark" ? "light" : "dark";
    const chosen = next === systemTheme() ? null : next;
    save(chosen);
    set(chosen);
  });
  system.addEventListener("change", changed);
  // Chosen in another tab.
  addEventListener("storage", ({ key, newValue }) => {
    if (key === "theme" || key === null) set(newValue);
  });
}
