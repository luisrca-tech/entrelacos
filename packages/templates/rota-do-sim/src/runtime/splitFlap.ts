/** Characters a flap can show on its way to the final one. */
export const FLAP_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

const FLIPPING = /[\p{L}\p{N}]/u;

export type FlapOptions = {
  alphabet?: string;
  /** Frames every character flips before the first one settles. */
  minFlips?: number;
  /** Extra frames between one character settling and the next. */
  stagger?: number;
  random?: () => number;
};

/**
 * Frames of a split-flap board that ends on `target`. Letters and digits flip
 * through the alphabet and settle from left to right; spaces and punctuation
 * stay still. Every frame has the target's length and the last one is the target.
 */
export function flapFrames(
  target: string,
  options: FlapOptions = {},
): string[] {
  const {
    alphabet = FLAP_ALPHABET,
    minFlips = 6,
    stagger = 2,
    random = Math.random,
  } = options;
  const characters = Array.from(target);
  const flipping = characters.map((character) => FLIPPING.test(character));
  if (!flipping.some(Boolean)) return [target];
  const total = minFlips + (characters.length - 1) * stagger + 1;
  const frames: string[] = [];
  for (let frame = 0; frame < total; frame += 1) {
    frames.push(
      characters
        .map((character, index) => {
          if (!flipping[index] || frame >= minFlips + index * stagger)
            return character;
          return transient(character, alphabet, random);
        })
        .join(""),
    );
  }
  return frames;
}

/** A random alphabet character that is never the final one. */
function transient(
  final: string,
  alphabet: string,
  random: () => number,
): string {
  const choices = Array.from(alphabet).filter(
    (option) => option !== final.toUpperCase(),
  );
  if (choices.length === 0) return final;
  const index = Math.min(
    choices.length - 1,
    Math.floor(Math.max(0, random()) * choices.length),
  );
  return choices[index];
}
