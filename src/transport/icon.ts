// The logo, for an app that shows a server's icon (MCP 2025-11-25, "Icons").
// It is website/static/apple-touch-icon.png, and a test holds the two to the
// same bytes. A PNG, which every app that shows icons must take; an SVG, it
// only should. And whole in a `data:` address: over stdio there is no server to
// ask for a picture, and over HTTP nothing more has to be public.

const PNG = [
  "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",
  "AABJRU5ErkJggg==",
].join("");

export const ICONS = [
  {
    src: `data:image/png;base64,${PNG}`,
    mimeType: "image/png",
    sizes: ["180x180"],
  },
];
