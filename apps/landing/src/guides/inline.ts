export type Segment =
  | { kind: "text" | "strong"; text: string }
  | { kind: "link"; text: string; href: string }
  | { kind: "cite"; source: number };

const markup = /\[\^(\d+)\]|\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*/g;

/** Splits a text of types.ts into the pieces the page renders. */
export function segments(value: string): Segment[] {
  const parts: Segment[] = [];
  let end = 0;
  for (const match of value.matchAll(markup)) {
    if (match.index > end)
      parts.push({ kind: "text", text: value.slice(end, match.index) });
    const [whole, source, label, href, strong] = match;
    if (source) parts.push({ kind: "cite", source: Number(source) });
    else if (href) parts.push({ kind: "link", text: label, href });
    else parts.push({ kind: "strong", text: strong });
    end = match.index + whole.length;
  }
  if (end < value.length) parts.push({ kind: "text", text: value.slice(end) });
  return parts;
}

/** The same text for structured data: no markup, no source numbers. */
export const plainText = (value: string) =>
  segments(value)
    .map((part) => (part.kind === "cite" ? "" : part.text))
    .join("");
