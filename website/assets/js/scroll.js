// What scrolls inside itself can be reached with the keyboard, and only while
// it does: Safari doesn't do it alone, and a stop on every table that fits
// would only be in the way.

const NAMES = { DIV: "Table", PRE: "Code" };

function update(box) {
  const scrolls = box.scrollWidth > box.clientWidth;
  if (scrolls) {
    box.tabIndex = 0;
    box.setAttribute("role", "group");
    box.setAttribute(
      "aria-label",
      `${box.matches(".mermaid") ? "Diagram" : NAMES[box.tagName]}, scrolls sideways`,
    );
  } else {
    for (const name of ["tabindex", "role", "aria-label"]) {
      box.removeAttribute(name);
    }
  }
}

export function startScroll() {
  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) update(target.closest(".table-box, pre"));
  });
  for (const box of document.querySelectorAll(
    ".prose .table-box, .prose pre",
  )) {
    observer.observe(box);
    // What is inside can grow alone: a font that loads, a diagram drawn.
    if (box.firstElementChild) observer.observe(box.firstElementChild);
  }
}
