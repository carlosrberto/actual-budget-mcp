// Draws the page's Mermaid diagrams, in the page's colors, and again when its
// theme changes. The library is only on pages that have one, loaded before
// this (layouts/_partials/head/assets.html).

import { makeEnlarger } from "./enlarge.js";
import { onTheme, theme } from "./theme.js";

// How much of its own size a diagram keeps at least: its text is 16px, and 12
// can still be read. A wider one scrolls inside its box.
const SMALLEST = 0.75;

/** The page's color `name`, as the browser shows it now. */
function color(name) {
  const probe = document.createElement("span");
  probe.style.color = `var(--${name})`;
  document.body.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}

const GAP = 20;
const MARGIN = 8;

/**
 * How wide a sequence diagram's columns are to fit in `room` pixels: from 100,
 * where its labels still read well, to Mermaid's own 150.
 */
function columnWidth(source, room) {
  const columns = source.match(/^\s*(?:participant|actor)\s/gm)?.length ?? 1;
  const fits = (room - 2 * MARGIN - GAP * (columns - 1)) / columns;
  return Math.min(150, Math.max(100, Math.floor(fits)));
}

function configuration(source, room) {
  const [bg, paper, raised, line, text, muted] = [
    "bg",
    "paper",
    "raised",
    "line",
    "text",
    "muted",
  ].map(color);
  return {
    startOnLoad: false,
    securityLevel: "strict",
    suppressErrorRendering: true,
    theme: "base",
    // Closer together than by default, to fit in the page.
    flowchart: { nodeSpacing: 20, rankSpacing: 36, wrappingWidth: 160 },
    sequence: {
      wrap: true, // a long label takes more lines, not more width
      width: columnWidth(source, room),
      wrapPadding: 4,
      actorMargin: GAP,
      diagramMarginX: MARGIN,
    },
    themeVariables: {
      darkMode: theme() === "dark",
      fontFamily: getComputedStyle(document.body).fontFamily,
      fontSize: "16px",
      background: bg,
      primaryColor: paper,
      primaryTextColor: text,
      primaryBorderColor: muted,
      secondaryColor: raised,
      tertiaryColor: bg,
      tertiaryTextColor: text,
      tertiaryBorderColor: line,
      lineColor: muted,
      textColor: text,
      edgeLabelBackground: bg,
      noteBkgColor: raised,
      noteTextColor: text,
      noteBorderColor: line,
      activationBkgColor: raised,
      labelBoxBkgColor: paper,
    },
  };
}

/** What a diagram is called: the heading it is under, if there is one. */
function nameOf(box) {
  const above = [...document.querySelectorAll("h1, .prose :is(h2, h3, h4)")]
    .filter(
      (heading) =>
        heading.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING,
    )
    .at(-1);
  if (!above) return "Untitled";
  // Without the link that follows a heading's text.
  return above.textContent.replace(/#$/, "").trim();
}

export function startDiagrams() {
  const boxes = [...document.querySelectorAll("pre.mermaid")];
  if (boxes.length === 0) return;
  const { mermaid } = globalThis;
  const sources = boxes.map((box) => box.textContent);
  const enlarger = makeEnlarger();
  let count = 0;
  const draw = async () => {
    for (const [index, box] of boxes.entries()) {
      mermaid.initialize(configuration(sources[index], box.clientWidth));
      count += 1;
      const { svg } = await mermaid.render(`diagram-${count}`, sources[index]);
      box.innerHTML = svg;
      box.dataset.drawn = "";
      const drawing = box.querySelector("svg");
      const name = nameOf(box);
      drawing.setAttribute("aria-label", `Diagram: ${name}`);
      const natural = Number.parseFloat(drawing.style.maxWidth);
      drawing.style.minWidth = `${natural * SMALLEST}px`;
      enlarger.drawn(box, name);
    }
  };
  // One drawing at a time: Mermaid keeps its configuration for all.
  let last = document.fonts.ready.then(draw);
  let drawn = theme();
  onTheme(() => {
    if (theme() === drawn) return;
    drawn = theme();
    last = last.catch(() => {}).then(draw);
  });
}
