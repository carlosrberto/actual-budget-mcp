// The page's one script: a Copy button beside each value to copy. The buttons
// are made here and not in the HTML, so that nobody sees one that does
// nothing: without scripts, or where a browser has no clipboard for the page
// (it needs HTTPS, or this computer), one click still selects the value.
//
// Text for the browser, served as it is. It asks nothing of the network, and
// the page's policy would refuse it.

export const COPY_SCRIPT = `"use strict";
if (navigator.clipboard) {
  for (const value of document.querySelectorAll("dd code")) {
    const term = value.closest("dd").previousElementSibling;
    const button = document.createElement("button");
    const row = document.createElement("span");
    let timer;
    const say = (text) => {
      button.textContent = text;
      clearTimeout(timer);
      timer = setTimeout(() => { button.textContent = "Copy"; }, 2000);
    };
    button.type = "button";
    button.className = "quiet copy-button";
    button.textContent = "Copy";
    button.setAttribute("aria-live", "polite");
    button.title = "Copy: " + term.textContent;
    button.addEventListener("click", () => {
      navigator.clipboard.writeText(value.textContent).then(
        () => say("Copied"),
        () => say("Not copied"),
      );
    });
    row.className = "copy-row";
    value.replaceWith(row);
    row.append(value, button);
  }
}
`;
