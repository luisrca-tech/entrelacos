/**
 * Content of the search pages. Texts accept a small inline markup, read by
 * inline.ts: `[label](href)`, `**strong**` and `[^1]` for a numbered source.
 */

export type Item = { title: string; text: string; href?: string };

export type Table = {
  caption: string;
  /** Column headings; the first one names the rows. */
  head: string[];
  /** The first cell of each row is its heading. */
  rows: { cells: string[]; ours?: boolean }[];
  /** Column of ours, when the table compares by column. */
  ours?: number;
  /** Short values: stays a table on small screens. */
  compact?: boolean;
};

/** A phone screen or a panel sheet from public/product or public/real. */
export type Picture = {
  src: string;
  alt: string;
  width: number;
  height: number;
};

export type Block =
  | { type: "text"; text: string; small?: boolean }
  | { type: "list"; items: string[] }
  | { type: "checks"; items: string[] }
  | { type: "steps"; items: string[] }
  | { type: "message"; title?: string; text: string }
  | { type: "table"; table: Table }
  /** Named parts side by side: what a model shows, whom each option suits. */
  | { type: "parts"; items: Item[] }
  | { type: "couple"; actions: Action[] }
  | { type: "models"; items: (Item & { clip: string; links: Action[] })[] };

export type Section = {
  title: string;
  /** Where the content sits: beside its title, or below it at full width. */
  layout: "beside" | "wide";
  tone?: "sage" | "sand";
  picture?: Picture;
  blocks: Block[];
};

export type Action = { label: string; href: string; external?: boolean };

export type GuidePage = {
  /** Public address, without a trailing slash. */
  slug: string;
  /** Short name in the breadcrumb. */
  name: string;
  title: string;
  description: string;
  h1: string;
  /** Pages above this one, from the home page down. */
  trail: Action[];
  lede: string[];
  /** Small print below the lede: who wrote it, what is fictitious. */
  notice?: string;
  /** Links beside the lede. WhatsApp is not one of them: see contactLabel. */
  actions: Action[];
  hero:
    | { kind: "plain" }
    | { kind: "picture"; pictures: Picture[] }
    /** A model page opens with the recorded tour of its demonstration. */
    | { kind: "tour"; clip: string; label: string; tone: string };
  sections: Section[];
  faq: { question: string; answer: string }[];
  sources?: { title: string; items: string[] };
  /** Label of the WhatsApp button that closes the page. */
  contactLabel: string;
  related: Action[];
};
