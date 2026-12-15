import {
  type HeroAction,
  type ImageMedia,
  type SectionContent,
  validateMedia,
  validateNavigation,
  validateSectionContent,
  validateSectionIds,
  validateSerializableContent,
} from "./content";

/**
 * An older photo that the cover or the story photo is compared against with a
 * slider. The matching entry of `photos` is the "after" side.
 */
export type PhotoComparison = {
  before: ImageMedia;
  beforeLabel: string;
  afterLabel: string;
};

export type LetterContent = {
  cover: SectionContent;
  dateLabel: string;
  locationLabel: string;
  monogram: string;
  /** Decorative monogram artwork shown in the cover badge instead of the text. */
  monogramImage?: { src: string; width: number; height: number };
  action: HeroAction;
  story: SectionContent & { paragraphs: readonly string[] };
  photos: readonly ImageMedia[];
  /** Turns the cover and/or story photo into a before and after slider. */
  photoComparisons?: { cover?: PhotoComparison; story?: PhotoComparison };
  signature: string;
  coverHandoff?: string;
  storyHandoff?: string;
};

export function validateLetterContent(content: LetterContent): void {
  validateSerializableContent(content);
  validateSectionContent(content.cover, "letter.cover");
  validateSectionContent(content.story, "letter.story");
  validateSectionIds([
    content.cover.id,
    `${content.cover.id}-title`,
    content.story.id,
    `${content.story.id}-title`,
  ]);
  for (const key of [
    "dateLabel",
    "locationLabel",
    "monogram",
    "signature",
  ] as const) {
    if (typeof content[key] !== "string" || !content[key].trim())
      throw new TypeError(`letter.${key} must be a non-empty string`);
  }
  if (content.monogramImage !== undefined) {
    const { src, width, height } = content.monogramImage;
    if (
      typeof src !== "string" ||
      !src.trim() ||
      ![width, height].every((value) => Number.isInteger(value) && value > 0)
    )
      throw new TypeError(
        "letter.monogramImage requires a source and positive integer dimensions",
      );
  }
  for (const key of ["coverHandoff", "storyHandoff"] as const) {
    const value = content[key];
    if (value !== undefined && (typeof value !== "string" || !value.trim()))
      throw new TypeError(`letter.${key} must be a non-empty string`);
  }
  validateNavigation({
    ariaLabel: "Letter reply",
    menuLabel: "Menu",
    links: [content.action],
  });
  if (
    !Array.isArray(content.photos) ||
    content.photos.length < 2 ||
    content.photos.length > 3
  )
    throw new TypeError("letter requires two or three photos");
  content.photos.forEach((photo) => {
    if (photo.kind !== "image")
      throw new TypeError("letter photos must be images");
    validateMedia(photo);
  });
  if (
    !Array.isArray(content.story.paragraphs) ||
    content.story.paragraphs.length === 0 ||
    content.story.paragraphs.some(
      (paragraph) => typeof paragraph !== "string" || !paragraph.trim(),
    )
  )
    throw new TypeError("letter story requires non-empty paragraphs");
  validatePhotoComparisons(content);
}

function validatePhotoComparisons(content: LetterContent): void {
  const comparisons = content.photoComparisons;
  if (comparisons === undefined) return;
  for (const slot of ["cover", "story"] as const) {
    const comparison = comparisons[slot];
    if (comparison === undefined) continue;
    const name = `letter.photoComparisons.${slot}`;
    if (comparison.before?.kind !== "image")
      throw new TypeError(`${name}.before must be an image`);
    validateMedia(comparison.before, `${name}.before`);
    for (const key of ["beforeLabel", "afterLabel"] as const) {
      if (typeof comparison[key] !== "string" || !comparison[key].trim())
        throw new TypeError(`${name}.${key} must be a non-empty string`);
    }
  }
  if (comparisons.story && content.photos.length === 3)
    throw new TypeError(
      "letter.photoComparisons.story cannot be used with an insert photo",
    );
}
