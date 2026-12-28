// The theme someone chose, before the page is drawn, so that it never shows
// in the other one first. In the page itself; theme.js does the rest.
try {
  const theme = localStorage.getItem("theme");
  if (theme === "light" || theme === "dark") {
    document.documentElement.dataset.theme = theme;
  }
} catch {}
