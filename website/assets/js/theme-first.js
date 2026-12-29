// The theme someone chose, before the page is drawn, so that it never shows
// in the other one first. Loaded before the rest of the page, which waits for
// it; theme.js does the rest.
try {
  const theme = localStorage.getItem("theme");
  if (theme === "light" || theme === "dark") {
    document.documentElement.dataset.theme = theme;
  }
} catch {}
