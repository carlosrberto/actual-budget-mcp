// The search box: the button or "/" opens it, the arrows go through what it
// finds. It reads search.json, which this site makes, on first use.

import { excerpt, search } from "./match.ts";

function result(section, query) {
  const link = document.createElement("a");
  link.href = section.url;
  const title = document.createElement("strong");
  title.textContent = section.heading
    ? `${section.page}: ${section.heading}`
    : section.page;
  link.append(title);
  for (const { text, found } of excerpt(section.text, query)) {
    if (found) {
      const mark = document.createElement("mark");
      mark.textContent = text;
      link.append(mark);
    } else {
      link.append(text);
    }
  }
  const item = document.createElement("li");
  item.append(link);
  return item;
}

function status(count, query) {
  if (query.trim() === "") return "Type a word, such as “statement”.";
  if (count === 0) return "Nothing has all these words. Try fewer.";
  return count === 1 ? "1 result" : `${count} results`;
}

const isTyping = (element) =>
  element.closest("input, textarea, select, [contenteditable]") !== null;

export function startSearch() {
  const dialog = document.querySelector("dialog.search");
  const button = document.querySelector(".search-open");
  const input = dialog.querySelector("input");
  const list = dialog.querySelector(".search-results");
  const note = dialog.querySelector(".search-status");

  let sections;
  const load = async () => {
    if (sections) return;
    const answer = await fetch(dialog.dataset.index);
    if (!answer.ok) throw new Error(`${answer.status}`);
    sections = await answer.json();
  };
  const show = async () => {
    try {
      await load();
    } catch {
      note.textContent =
        "The search couldn't load. Check your connection, then type again.";
      return;
    }
    const found = search(sections, input.value);
    list.replaceChildren(
      ...found.map((section) => result(section, input.value)),
    );
    list.scrollTop = 0;
    note.textContent = status(found.length, input.value);
  };
  const open = () => {
    if (dialog.open) return;
    dialog.showModal();
    input.select();
    show();
  };

  button.hidden = false;
  button.addEventListener("click", open);
  input.addEventListener("input", show);
  addEventListener("keydown", (event) => {
    const combined = event.metaKey || event.ctrlKey || event.altKey;
    if (event.key !== "/" || combined || isTyping(event.target)) return;
    event.preventDefault();
    open();
  });
  dialog.addEventListener("keydown", (event) => {
    const links = [...list.querySelectorAll("a")];
    if (event.key === "Enter" && event.target === input) {
      event.preventDefault(); // or the form would close the box
      links[0]?.click();
    }
    // A search field takes the first Escape to empty itself.
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step === undefined || links.length === 0) return;
    event.preventDefault();
    const next = links.indexOf(document.activeElement) + step;
    (links[Math.min(next, links.length - 1)] ?? input).focus();
  });
  // A result on this same page changes no page: the box has to go.
  list.addEventListener("click", ({ target }) => {
    if (target.closest("a")) dialog.close();
  });
  // For browsers without `closedby`: a click outside the box is on the dialog
  // itself, outside its edges.
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    dialog.addEventListener("click", ({ target, clientX, clientY }) => {
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      const inside =
        clientX >= left &&
        clientX <= right &&
        clientY >= top &&
        clientY <= bottom;
      if (target === dialog && !inside) dialog.close();
    });
  }
}
