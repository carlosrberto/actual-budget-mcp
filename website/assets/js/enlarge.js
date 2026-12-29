// Opens a diagram large, in a box over the whole window: its button does it,
// or a click on the diagram. It is half as large again there as on the page, or
// as wide as the box: a tall one starts at its top, and the box scrolls. A click on it shows it whole, and
// another zooms in around that point.

import { closeOutside } from "./dialog.js";
import { near, opensWhole, whole, withOwnIds } from "./drawing.ts";

function button(className, text) {
  const made = document.createElement("button");
  made.type = "button";
  made.className = className;
  made.textContent = text;
  return made;
}

/** The dialog, one for all the page's diagrams, and `open(box, name, from)`. */
function makeDialog() {
  const dialog = document.createElement("dialog");
  dialog.className = "large";
  dialog.setAttribute("closedby", "any");
  const title = document.createElement("p");
  title.id = "large-title";
  dialog.setAttribute("aria-labelledby", title.id);
  const zoom = button("large-zoom", "");
  const close = button("large-close", "Close");
  const bar = document.createElement("div");
  bar.className = "large-bar";
  bar.append(title, zoom, close);
  const stage = document.createElement("div");
  stage.className = "large-stage";
  stage.setAttribute("role", "group");
  stage.setAttribute("aria-label", "The diagram");
  dialog.append(bar, stage);
  document.body.append(dialog);

  let shown; // the page's box whose diagram is open
  let page = 1; // how many times its own size it is there
  let isNear = false;

  const roomNow = () => {
    const { paddingLeft, paddingTop } = getComputedStyle(stage);
    // What a scrollbar's coming doesn't change: its width is kept free in
    // main.css, and the height is with it.
    return {
      width: stage.clientWidth - 2 * Number.parseFloat(paddingLeft),
      height: stage.offsetHeight - 2 * Number.parseFloat(paddingTop),
    };
  };
  const size = () => {
    const drawing = stage.querySelector("svg");
    if (!drawing) return;
    const own = drawing.viewBox.baseVal;
    const scale = (isNear ? near : whole)(own, roomNow(), page);
    drawing.style.width = `${own.width * scale}px`;
    drawing.style.height = `${own.height * scale}px`;
  };
  const setNear = (to) => {
    isNear = to;
    stage.toggleAttribute("data-near", isNear);
    // A stop for the keyboard only while it scrolls, as scroll.js does.
    stage.tabIndex = isNear ? 0 : -1;
    zoom.textContent = isNear ? "Show it whole" : "Zoom in";
    size();
  };
  /** Zooms in or out, and keeps the point of the drawing at x, y there. */
  const zoomAt = (x, y) => {
    const drawing = stage.querySelector("svg");
    const before = drawing.getBoundingClientRect();
    setNear(!isNear);
    const after = drawing.getBoundingClientRect();
    const across = (x - before.left) / before.width;
    const down = (y - before.top) / before.height;
    stage.scrollLeft += after.left + across * after.width - x;
    stage.scrollTop += after.top + down * after.height - y;
  };
  const fill = () => {
    const copy = document.createElement("template");
    // Safe as markup: it is what Mermaid drew, at securityLevel "strict", from
    // this repo's own docs, and the page's policy runs no script but the site's.
    copy.innerHTML = withOwnIds(shown.querySelector("svg").outerHTML, "-large");
    const drawing = copy.content.querySelector("svg");
    // The page's sizes: here it has its own.
    drawing.removeAttribute("width");
    drawing.style.minWidth = "";
    drawing.style.maxWidth = "none";
    stage.replaceChildren(drawing);
    size();
  };

  zoom.addEventListener("click", () => {
    // From the button there is no point: the top, where a diagram starts.
    const { left, top, width } = stage
      .querySelector("svg")
      .getBoundingClientRect();
    zoomAt(left + width / 2, top);
    if (isNear) stage.focus(); // where the arrow keys scroll it
  });
  close.addEventListener("click", () => dialog.close());
  stage.addEventListener("click", ({ target, clientX, clientY }) => {
    if (target === stage)
      dialog.close(); // around the diagram
    else zoomAt(clientX, clientY);
  });
  closeOutside(dialog);
  dialog.addEventListener("close", () => {
    // It comes a moment later: by then another may be open.
    if (dialog.open) return;
    shown = undefined;
    stage.replaceChildren();
  });
  new ResizeObserver(size).observe(stage);

  return {
    open(box, name, from) {
      shown = box;
      const there = box.querySelector("svg");
      const own = there.viewBox.baseVal;
      page = there.getBoundingClientRect().width / own.width;
      title.textContent = name;
      // Closed, a dialog gives the focus back to what had it.
      from.focus({ preventScroll: true });
      dialog.showModal();
      fill();
      setNear(!opensWhole(own, roomNow(), page));
      stage.scrollTo(0, 0);
      if (isNear) stage.focus();
    },
    /** The box has a new drawing, in another theme's colors. */
    redrawn(box) {
      if (box !== shown) return;
      const { scrollLeft, scrollTop } = stage;
      fill();
      stage.scrollTo(scrollLeft, scrollTop);
    },
  };
}

/** Makes the page's diagrams open large, one by one as they are drawn. */
export function makeEnlarger() {
  const dialog = makeDialog();
  const ready = new Set();
  return {
    /** To call after each drawing of the diagram in `box`, called `name`. */
    drawn(box, name) {
      if (ready.has(box)) {
        dialog.redrawn(box);
        return;
      }
      ready.add(box);
      const enlarge = button("copy", "Enlarge");
      enlarge.setAttribute("aria-label", `Enlarge the diagram: ${name}`);
      enlarge.setAttribute("aria-haspopup", "dialog");
      const frame = document.createElement("div");
      frame.className = "diagram";
      box.before(frame);
      frame.append(enlarge, box);
      const open = () => dialog.open(box, name, enlarge);
      enlarge.addEventListener("click", open);
      box.addEventListener("click", ({ target }) => {
        // Not when they were following a link, or selecting its text.
        if (target.closest("a") || !getSelection().isCollapsed) return;
        if (target.closest("svg")) open();
      });
    },
  };
}
