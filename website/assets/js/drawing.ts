// How large an enlarged diagram is, and its copy's ids: what enlarge.js needs
// that has no page in it.

export interface Size {
  readonly width: number;
  readonly height: number;
}

// Larger than this, a diagram of a few boxes is only blown up.
const LARGEST = 1.5;

/** How many times its own size a drawing is, to be seen whole in `room`. */
export function whole(drawing: Size, room: Size): number {
  return Math.min(
    room.width / drawing.width,
    room.height / drawing.height,
    LARGEST,
  );
}

/**
 * Whether it opens whole: only if that isn't smaller than `page`, how many
 * times its own size it is on the page.
 */
export function opensWhole(drawing: Size, room: Size, page: number): boolean {
  return whole(drawing, room) >= page;
}

/**
 * The same, to read it closely: as wide as the room, however tall, and never
 * smaller than on the page. One that opens whole is twice that.
 */
export function near(drawing: Size, room: Size, page: number): number {
  if (opensWhole(drawing, room, page)) return 2 * whole(drawing, room);
  return Math.max(page, Math.min(room.width / drawing.width, LARGEST));
}

/**
 * The markup of a drawing with ids of its own, so that it can be in the page
 * beside the one it was copied from. What refers to an id follows it: an
 * address (`url(#id)`), a style's selector, a label.
 */
export function withOwnIds(markup: string, suffix: string): string {
  const ids = new Set(
    [...markup.matchAll(/\sid="([^"]+)"/g)].map(([, id = ""]) => id),
  );
  if (ids.size === 0) return markup;
  const own = (id: string) => (ids.has(id) ? id + suffix : id);
  // The longest first: "a.b" is not "a" and a class.
  const any = [...ids]
    .sort((one, other) => other.length - one.length)
    .map((id) => id.replace(/[^\w-]/g, "\\$&"))
    .join("|");
  return markup
    .replace(/(\sid=")([^"]+)"/g, (_, before, id) => `${before}${own(id)}"`)
    .replace(new RegExp(`#(${any})(?![\\w-])`, "g"), (_, id) => `#${own(id)}`)
    .replace(
      /(\saria-(?:labelledby|describedby)=")([^"]*)"/g,
      (_, before, list) => `${before}${list.split(" ").map(own).join(" ")}"`,
    );
}
