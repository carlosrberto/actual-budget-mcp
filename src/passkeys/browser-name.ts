// What to call a new passkey until its person gives it another name: the
// browser and the system it was made in, such as "Safari on Mac". Only to be
// read, so a browser that says it is another does no harm.

/** In this order: most say they are Safari or Chrome too. */
const BROWSERS: readonly (readonly [RegExp, string])[] = [
  [/\bEdg(e|A|iOS)?\//, "Edge"],
  [/\b(OPR|OPT)\//, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\b(Firefox|FxiOS)\//, "Firefox"],
  [/\b(Chrome|CriOS|Chromium)\//, "Chrome"],
  [/\bSafari\//, "Safari"],
];
const SYSTEMS: readonly (readonly [RegExp, string])[] = [
  [/\biPhone\b/, "iPhone"],
  [/\biPad\b/, "iPad"],
  [/\bAndroid\b/, "Android"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bWindows\b/, "Windows"],
  [/\bMacintosh\b/, "Mac"],
  [/\bLinux\b/, "Linux"],
];

const firstIn = (known: readonly (readonly [RegExp, string])[], text: string) =>
  known.find(([mark]) => mark.test(text))?.[1];

/** `userAgent` as the browser sent it, if it did. */
export function browserName(userAgent: string | undefined): string {
  const text = userAgent?.slice(0, 500) ?? "";
  const browser = firstIn(BROWSERS, text);
  const system = firstIn(SYSTEMS, text);
  if (browser === undefined) return system ?? "Passkey";
  return system === undefined ? browser : `${browser} on ${system}`;
}
