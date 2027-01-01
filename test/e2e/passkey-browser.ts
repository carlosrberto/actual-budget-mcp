// Someone with a browser and a device that has passkeys: a real Chrome, and its
// virtual authenticator (WebAuthn Level 3, 11, which the DevTools protocol has
// as `WebAuthn`), so that the page's script, the browser's own checks and the
// server's are all tested together. They read the page and press what it says,
// as a person does.

import { setTimeout as wait } from "node:timers/promises";
import type { Chrome } from "../harness/chrome.js";

const UNTIL_MS = 20_000;

export interface PasskeyBrowser {
  open(url: string): Promise<void>;
  /** Waits until the page says this; its text. */
  sees(text: string): Promise<string>;
  /** What is in the first of these, as HTML has it. */
  textsOf(selector: string): Promise<readonly string[]>;
  type(name: string, value: string): Promise<void>;
  /**
   * Presses the button or the link that says this, to the eye or to a screen
   * reader; the one in the row of a table that has `beside`, if it is given.
   */
  press(label: string, beside?: string): Promise<void>;
  /** Waits until it is at an address that starts so. */
  isAt(start: string): Promise<URL>;
  /** Loads the page again, sending its form again if one made it. */
  reload(): Promise<void>;
  /** The page's clock goes on by this much, as if it were left open. */
  leaveOpen(ms: number): Promise<void>;
  /** How many passkeys their device has. */
  passkeysOnDevice(): Promise<number>;
  /** They have another device now, with no passkey yet. */
  changeDevice(): Promise<void>;
}

export async function passkeyBrowser(chrome: Chrome): Promise<PasskeyBrowser> {
  const { send } = await chrome.newPerson();
  await send("WebAuthn.enable");
  const addDevice = async () =>
    (
      await send<{ authenticatorId: string }>(
        "WebAuthn.addVirtualAuthenticator",
        {
          options: {
            protocol: "ctap2",
            ctap2Version: "ctap2_1",
            transport: "internal",
            hasResidentKey: true,
            hasUserVerification: true,
            isUserVerified: true,
            automaticPresenceSimulation: true,
          },
        },
      )
    ).authenticatorId;
  let device = await addDevice();

  const run = async <T>(expression: string): Promise<T> => {
    const { result, exceptionDetails } = await send<{
      result: { value: T };
      exceptionDetails?: { text: string };
    }>("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      // As when a person presses something.
      userGesture: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.text);
    return result.value;
  };
  const text = () =>
    run<string>("document.body?.innerText ?? ''").catch(() => "");

  /** Asks again until it is so: a page may be on its way. */
  const until = async <T>(
    what: string,
    ask: () => Promise<T | false>,
  ): Promise<T> => {
    const end = Date.now() + UNTIL_MS;
    while (Date.now() < end) {
      // Between two pages there is none to ask.
      const answer = await ask().catch(() => false as const);
      if (answer !== false) return answer;
      await wait(50);
    }
    throw new Error(`Never ${what}. The page says:\n${await text()}`);
  };

  return {
    open: async (url) => {
      await send("Page.navigate", { url });
    },
    sees: (said) =>
      until(`saw "${said}"`, async () => {
        const all = await text();
        return all.includes(said) ? all : false;
      }),
    textsOf: (selector) =>
      run(
        `[...document.querySelectorAll(${JSON.stringify(selector)})].map((one) => one.textContent)`,
      ),
    type: (name, value) =>
      until(`found a field ${name}`, () =>
        run<true | false>(`(() => {
          const field = document.querySelector(${JSON.stringify(`[name="${name}"]:not([type="hidden"])`)});
          if (!field || document.readyState !== "complete") return false;
          field.value = ${JSON.stringify(value)};
          return true;
        })()`),
      ).then(() => undefined),
    press: (label, beside) =>
      until(`could press "${label}"`, () =>
        run<true | false>(`(() => {
          if (document.readyState !== "complete") return false;
          const label = ${JSON.stringify(label)};
          const beside = ${JSON.stringify(beside ?? null)};
          const one = [...document.querySelectorAll("button, a, summary")]
            .filter((one) => beside === null || one.closest("tr")?.textContent.includes(beside))
            .find((one) => [one.textContent.trim(), one.getAttribute("aria-label")].includes(label) && !one.disabled);
          one?.click();
          return one !== undefined;
        })()`),
      ).then(() => undefined),
    isAt: (start) =>
      until(`was at ${new URL(start).origin}`, async () => {
        const at = await run<string>("location.href");
        return at.startsWith(start) ? new URL(at) : false;
      }),
    reload: async () => {
      await send("Page.reload");
    },
    leaveOpen: (ms) =>
      run(
        `(() => { const now = Date.now; Date.now = () => now() + ${ms}; })()`,
      ),
    async passkeysOnDevice() {
      const { credentials } = await send<{ credentials: unknown[] }>(
        "WebAuthn.getCredentials",
        { authenticatorId: device },
      );
      return credentials.length;
    },
    async changeDevice() {
      await send("WebAuthn.removeVirtualAuthenticator", {
        authenticatorId: device,
      });
      device = await addDevice();
    },
  };
}
