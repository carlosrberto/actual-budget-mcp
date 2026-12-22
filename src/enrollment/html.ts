// Makes HTML: the one place where text becomes markup, and where it is
// escaped. In a template, every value is text unless it is `Html` already,
// and nothing else can make one.

export class Html {
  private constructor(readonly text: string) {}

  static from(
    strings: TemplateStringsArray,
    ...values: readonly Content[]
  ): Html {
    return new Html(
      strings.reduce(
        (text, part, index) => text + textOf(values[index - 1] ?? null) + part,
      ),
    );
  }
}

/** What a template takes: text and numbers are escaped, null is nothing. */
export type Content = string | number | Html | null | readonly Content[];

export const html = Html.from;

function textOf(content: Content): string {
  if (content === null) return "";
  if (content instanceof Html) return content.text;
  if (typeof content === "object") return content.map(textOf).join("");
  return String(content).replace(
    /[&<>"']/g,
    (mark) => `&#${mark.charCodeAt(0)};`,
  );
}
