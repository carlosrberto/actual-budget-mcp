// The page's one script (decision 0044): the theme someone chose, a switch for
// it, and a button with a copy icon beside each value to copy. The buttons are
// made here and not in the HTML, so that nobody sees one that does nothing:
// without scripts the page follows the system's theme, and there, or where a
// browser has no clipboard for the page (it needs HTTPS, or this computer),
// one click still selects a value.
//
// Text for the browser, served as it is, and run before the page is drawn, so
// that it never shows the other theme first. It asks nothing of the network,
// and the page's policy would refuse it.
//
// Where people sign in to this server itself, it also does what only a browser
// can (decision 0055): it asks for a passkey, with what the form says, and
// sends the answer in that form; and it takes a link's secret off the address
// and the tab's history, and sends it in a form too. The browser's own files may
// have kept it, which no script can undo (join-routes.ts). The bytes are turned
// to text here, as the browsers' own ways to do it are from 2025 (WebAuthn
// Level 3, 5.1.8 to 5.1.10) and some password managers leave them out.

export const SCRIPT = `"use strict";
const KEY = "actual-budget-mcp-theme";
const root = document.documentElement;
const system = matchMedia("(prefers-color-scheme: dark)");
const systemTheme = () => (system.matches ? "dark" : "light");
const theme = () => root.dataset.theme ?? systemTheme();
const useTheme = (chosen) => {
  if (chosen === "light" || chosen === "dark") root.dataset.theme = chosen;
  else delete root.dataset.theme;
};
try {
  useTheme(localStorage.getItem(KEY));
} catch {} // no storage: the system's

const ICONS = {
  copy: "M8 7h9v10H8zM5 13H3V3h9v2",
  done: "M4 10.5l4 4 8-9",
  failed: "M5 5l10 10M15 5L5 15",
  theme: "M10 2.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15z",
  half: "M10 2.5a7.5 7.5 0 0 1 0 15z",
};
const iconOf = (...shapes) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("aria-hidden", "true");
  for (const shape of shapes) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", shape);
    svg.append(path);
  }
  return svg;
};

// A choice of what the system already shows is no choice: it is followed again.
const addThemeSwitch = () => {
  const button = document.createElement("button");
  const label = () => {
    const text = "Use the " + (theme() === "dark" ? "light" : "dark") + " theme";
    button.setAttribute("aria-label", text);
    button.title = text;
  };
  button.type = "button";
  button.className = "quiet icon-button theme-switch";
  button.append(iconOf(ICONS.theme, ICONS.half));
  button.addEventListener("click", () => {
    const next = theme() === "dark" ? "light" : "dark";
    const chosen = next === systemTheme() ? null : next;
    try {
      if (chosen === null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, chosen);
    } catch {} // no storage: it lasts for this page
    useTheme(chosen);
    label();
  });
  system.addEventListener("change", label);
  // Chosen in another tab.
  addEventListener("storage", ({ key, newValue }) => {
    if (key !== KEY && key !== null) return;
    useTheme(newValue);
    label();
  });
  label();
  (document.querySelector(".who") ?? document.querySelector("header")).append(button);
};

const addCopyButtons = () => {
  if (!navigator.clipboard) return;
  for (const value of document.querySelectorAll("dd code")) {
    const term = value.closest("dd").previousElementSibling;
    const button = document.createElement("button");
    const row = document.createElement("span");
    const said = document.createElement("span");
    let timer;
    const say = (shape, text) => {
      button.replaceChildren(iconOf(shape));
      said.textContent = text;
      clearTimeout(timer);
      timer = setTimeout(() => {
        button.replaceChildren(iconOf(ICONS.copy));
        said.textContent = "";
      }, 2000);
    };
    button.type = "button";
    button.className = "quiet icon-button";
    button.title = "Copy";
    button.setAttribute("aria-label", "Copy: " + term.textContent);
    button.append(iconOf(ICONS.copy));
    button.addEventListener("click", () => {
      navigator.clipboard.writeText(value.textContent).then(
        () => say(ICONS.done, "Copied"),
        () => say(ICONS.failed, "Not copied"),
      );
    });
    said.className = "copy-said";
    said.setAttribute("role", "status");
    row.className = "copy-row";
    value.replaceWith(row);
    row.append(value, button, said);
  }
};

const bytesOf = (text) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (one) => one.charCodeAt(0));
const textOf = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/[+]/g, "-").replace(/[/]/g, "_").replace(/=+$/, "");
const withBytes = (known) => known?.map((one) => ({ ...one, id: bytesOf(one.id) }));

const createPasskey = async (options, name) => {
  const user = { ...options.user, id: bytesOf(options.user.id) };
  // As it is typed now: the options were made before.
  if (name) user.name = user.displayName = name;
  const made = await navigator.credentials.create({
    publicKey: {
      ...options,
      user,
      challenge: bytesOf(options.challenge),
      excludeCredentials: withBytes(options.excludeCredentials),
    },
  });
  const { clientDataJSON, attestationObject } = made.response;
  return {
    id: made.id,
    rawId: made.id,
    type: made.type,
    response: {
      clientDataJSON: textOf(clientDataJSON),
      attestationObject: textOf(attestationObject),
      transports: made.response.getTransports?.() ?? [],
    },
    clientExtensionResults: {},
  };
};

const usePasskey = async (options) => {
  const used = await navigator.credentials.get({
    publicKey: {
      ...options,
      challenge: bytesOf(options.challenge),
      allowCredentials: withBytes(options.allowCredentials),
    },
  });
  const { clientDataJSON, authenticatorData, signature, userHandle } = used.response;
  return {
    id: used.id,
    rawId: used.id,
    type: used.type,
    response: {
      clientDataJSON: textOf(clientDataJSON),
      authenticatorData: textOf(authenticatorData),
      signature: textOf(signature),
      ...(userHandle ? { userHandle: textOf(userHandle) } : {}),
    },
    clientExtensionResults: {},
  };
};

const WHY_NOT = {
  InvalidStateError: "This device or password manager already has a passkey of yours for this server. Use that one, or save the new one somewhere else.",
  NotAllowedError: "Nothing was done: it was cancelled, or took too long. Try again.",
};
/** For the answer to get there, and for a clock that isn't exact. */
const MARGIN_MS = 30000;

const addPasskeys = () => {
  const form = document.querySelector("form[data-passkey]");
  if (!form) return;
  const button = form.querySelector("button");
  const said = document.querySelector("[data-said]");
  const say = (text) => {
    said.textContent = text;
    said.hidden = text === "";
  };
  if (!window.PublicKeyCredential) {
    const instead = document.querySelector("template[data-no-passkeys]");
    if (instead) document.querySelector("main").replaceChildren(document.querySelector("main .mark"), instead.content);
    else say("This browser can't use passkeys. Open the page in another one.");
    return;
  }
  const options = JSON.parse(form.dataset.options);
  const ask = form.dataset.passkey === "create" ? createPasskey : usePasskey;
  // A device asked from then on might answer too late: a passkey would be made
  // that this server doesn't take, and stay there.
  const askBefore = Date.now() + Number(form.dataset.goodFor) - options.timeout - MARGIN_MS;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    say("");
    if (Date.now() > askBefore) {
      // With no answer, the same page comes back, and asks anew.
      form.elements.answer.value = "";
      form.submit();
      return;
    }
    try {
      const answer = await ask(options, form.elements.name?.value.trim());
      form.elements.answer.value = JSON.stringify(answer);
      form.submit();
    } catch (error) {
      say(WHY_NOT[error?.name] ?? "The passkey didn't work in this browser. Try again, or use another browser.");
      button.disabled = false;
    }
  });
  button.disabled = false;
  // Back from the next page: it may be shown as it was left.
  addEventListener("pageshow", ({ persisted }) => {
    if (persisted) location.reload();
  });
};

const openLink = () => {
  const form = document.querySelector("form[data-secret]");
  if (!form) return;
  form.elements.secret.value = location.hash.slice(1);
  history.replaceState(null, "", location.pathname);
  form.submit();
};

const addCopyCodes = () => {
  const button = document.querySelector("[data-copy-codes]");
  if (!button || !navigator.clipboard) return;
  button.hidden = false;
  button.addEventListener("click", () => {
    const codes = [...document.querySelectorAll(".codes code")].map((code) => code.textContent);
    navigator.clipboard.writeText(codes.join("\\n")).then(
      () => { button.textContent = "Copied"; },
      () => { button.textContent = "Not copied"; },
    );
  });
};

document.addEventListener("DOMContentLoaded", () => {
  addThemeSwitch();
  addCopyButtons();
  addPasskeys();
  addCopyCodes();
  openLink();
});
`;
