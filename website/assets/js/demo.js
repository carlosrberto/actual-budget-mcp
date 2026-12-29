// The home page's demonstration, played once when it comes into view, in a box
// that scrolls by itself to what is newest. The page's own scroll is never
// touched. What isn't shown yet takes no space, but is there for a screen
// reader, which has the whole conversation from the start.

import { createPlayer } from "./player.ts";

/**
 * How long a step stays the newest one, in milliseconds: long enough to read
 * it. A call is first running, then done.
 */
function lengthsOf(step) {
  const letters = step.textContent.trim().length;
  switch (step.dataset.step) {
    case "call":
      return [650, 200];
    case "thinking":
      return [500 + 18 * letters];
    case "message":
      return [600 + 18 * letters];
    default:
      return [1100 + 18 * letters];
  }
}
const LABELS = {
  waiting: "Play",
  playing: "Pause",
  paused: "Play",
  finished: "Replay",
};

export function startDemo() {
  const chat = document.querySelector(".chat");
  if (!chat) return;
  const log = chat.querySelector(".chat-log");
  const button = chat.querySelector(".chat-play");
  const steps = [...chat.querySelectorAll("[data-step]")];
  const moments = steps.flatMap((step, index) =>
    lengthsOf(step).map((length, part, all) => ({
      index,
      length,
      running: part < all.length - 1,
    })),
  );
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  // It goes on while it is wanted and nobody is reading what came before, or
  // a tool call they opened.
  let wanted = false;
  let reading = false;
  const opened = new Set();
  const held = () => reading || opened.size > 0;
  let lastTop = 0;

  const toEnd = () =>
    log.scrollTo({
      top: log.scrollHeight,
      behavior: still.matches ? "auto" : "smooth",
    });
  const show = (moment, state) => {
    const { index, running } = moments[moment];
    for (const [at, step] of steps.entries()) {
      step.toggleAttribute("data-later", at > index);
      step.toggleAttribute("data-running", at === index && running);
    }
    chat.dataset.state = state;
    button.setAttribute("aria-label", LABELS[state]);
    button.title = LABELS[state];
    lastTop = log.scrollTop; // when it starts again, there is less to scroll
    if (wanted && !held()) toEnd();
  };
  const player = createPlayer(
    moments.map(({ length }) => length),
    show,
  );
  const update = () => {
    if (player.state() === "finished") return;
    if (wanted && !held()) player.play();
    else player.pause();
  };
  const finish = () => {
    wanted = false;
    player.finish();
  };

  const settle = () => {
    button.hidden = still.matches;
    if (still.matches) finish();
  };
  still.addEventListener("change", settle);
  settle();
  if (still.matches) return;

  show(0, "waiting");
  button.addEventListener("click", () => {
    const playing = player.state() === "playing";
    wanted = !playing;
    reading = false;
    opened.clear();
    if (playing) player.pause();
    else player.play();
  });
  log.addEventListener("scroll", () => {
    const { scrollTop, scrollHeight, clientHeight } = log;
    // Only a person goes back up; this only goes down.
    if (scrollHeight - scrollTop - clientHeight < 8) reading = false;
    else if (scrollTop < lastTop - 1) reading = true;
    lastTop = scrollTop;
    update();
  });
  log.addEventListener(
    "toggle",
    ({ target }) => {
      if (target.open) opened.add(target);
      else opened.delete(target);
      update();
    },
    true, // `toggle` doesn't bubble
  );
  // The keyboard never lands on what can't be seen.
  log.addEventListener("focusin", ({ target }) => {
    const step = target.closest("[data-later]");
    if (!step) return;
    finish();
    log.scrollTop = step.offsetTop - log.clientHeight / 2;
  });
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      if (player.state() !== "waiting") return;
      wanted = true;
      update();
    },
    { rootMargin: "0px 0px -25% 0px" },
  );
  observer.observe(chat);
}
