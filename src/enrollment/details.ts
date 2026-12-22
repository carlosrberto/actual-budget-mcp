// What someone types in their AI client to connect, for the page to show
// (decision 0027): a list from a file, as text, with no meaning to this
// server. One of them may be a client's secret, so an error says the place
// in the list and never what is there.

export interface Detail {
  readonly label: string;
  readonly value: string;
  /** Shown only when asked for. */
  readonly secret: boolean;
}

/** Follows the variable's name. */
export class DetailsError extends Error {
  override readonly name = "DetailsError";
}

const FIELDS = new Set(["label", "value", "secret"]);

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "" && value.length <= 2000;

export function detailsFrom(text: string): readonly Detail[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Not JSON.parse's message: it quotes the text around the error.
    throw new DetailsError("It is not valid JSON.");
  }
  if (!Array.isArray(parsed)) {
    throw new DetailsError(
      'It must be a JSON list of { "label", "value", "secret"? }.',
    );
  }
  return parsed.map((entry: unknown, index) => {
    const at = `Its entry ${index + 1}`;
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new DetailsError(`${at} is not an object.`);
    }
    if (Object.keys(entry).some((key) => !FIELDS.has(key))) {
      throw new DetailsError(
        `${at} has a field besides "label", "value" and "secret".`,
      );
    }
    const { label, value, secret = false } = entry as Record<string, unknown>;
    if (!isText(label) || !isText(value)) {
      throw new DetailsError(
        `${at} must have a "label" and a "value", as text of at most 2000 characters.`,
      );
    }
    if (typeof secret !== "boolean") {
      throw new DetailsError(
        `${at} must have "secret" as true or false, without quotes.`,
      );
    }
    return { label, value, secret };
  });
}
