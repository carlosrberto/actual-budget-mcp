// A Copy button on each code block that has a language: one without is what
// someone sees, such as a command's output. Without scripts, or without a clipboard
// (a site not over HTTPS), there is none.

const LABEL = "Copy";

async function copy(button, text) {
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Couldn't copy";
  }
  setTimeout(() => {
    button.textContent = LABEL;
  }, 2000);
}

export function startCopy() {
  if (!navigator.clipboard) return;
  for (const code of document.querySelectorAll(".prose pre.chroma code")) {
    const pre = code.parentElement;
    const text = code.textContent.replace(/\n$/, "");
    const box = document.createElement("div");
    box.className = text.includes("\n") ? "code-box" : "code-box one-line";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy";
    button.textContent = LABEL;
    button.setAttribute("aria-live", "polite");
    button.addEventListener("click", () => copy(button, text));
    pre.before(box);
    box.append(button, pre);
  }
}
