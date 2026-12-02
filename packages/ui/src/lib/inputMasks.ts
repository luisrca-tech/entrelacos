/**
 * Display masks for Brazilian identity, address and card fields. Each one
 * keeps only digits, caps their count and re-inserts the separators, so it can
 * run on every keystroke or paste. Validation stays with the form schemas.
 */
export type InputMask = (value: string) => string;

const digitsOf = (value: string, max: number) =>
  value.replace(/\D/g, "").slice(0, max);

/** Joins the digit groups that have started, each after its separator. */
function group(digits: string, sizes: number[], separators: string[]) {
  let output = "";
  let start = 0;
  sizes.forEach((size, index) => {
    const part = digits.slice(start, start + size);
    if (!part) return;
    output += (index > 0 ? separators[index - 1] : "") + part;
    start += size;
  });
  return output;
}

/** "52998224725" → "529.982.247-25". */
export const formatCpf: InputMask = (value) =>
  group(digitsOf(value, 11), [3, 3, 3, 2], [".", ".", "-"]);

/** "01310100" → "01310-100". */
export const formatCep: InputMask = (value) =>
  group(digitsOf(value, 8), [5, 3], ["-"]);

/** Max length of a masked mobile phone: "(11) 98765-4321". */
export const BRAZIL_PHONE_MASK_LENGTH = 15;

/**
 * "(11) 98765-4321" for mobiles and "(11) 3265-4321" for landlines. A pasted
 * +55 country code is dropped.
 */
export const formatBrazilPhone: InputMask = (value) => {
  let digits = value.replace(/\D/g, "");
  if (digits.length > 11 && digits.startsWith("55")) digits = digits.slice(2);
  digits = digits.slice(0, 11);
  if (!digits) return "";
  const area = `(${digits.slice(0, 2)}`;
  if (digits.length <= 2) return area;
  const local = digits.slice(2);
  const split = digits.length === 11 ? 5 : 4;
  return `${area}) ${group(local, [split, 4], ["-"])}`;
};

/**
 * Groups of four ("5502 0918 2906 3404", up to 19 digits), or 4-6-5 for
 * American Express, whose numbers start with 34 or 37.
 */
export const formatCardNumber: InputMask = (value) => {
  const amex = /^3[47]/.test(value.replace(/\D/g, ""));
  const digits = digitsOf(value, amex ? 15 : 19);
  return amex
    ? group(digits, [4, 6, 5], [" ", " "])
    : group(digits, [4, 4, 4, 4, 3], [" ", " ", " ", " "]);
};

/**
 * "MM/AA" or "MM/AAAA". A first digit from 2 to 9 can only be a month, so it
 * becomes "0" + digit.
 */
export const formatCardExpiry: InputMask = (value) => {
  let digits = value.replace(/\D/g, "");
  if (/^[2-9]/.test(digits)) digits = `0${digits}`;
  return group(digits.slice(0, 6), [2, 4], ["/"]);
};

/** Card security code: three or four digits. */
export const formatCardSecurityCode: InputMask = (value) => digitsOf(value, 4);

/** The part of an input element that {@link applyInputMask} touches. */
export type MaskableInput = {
  value: string;
  selectionStart: number | null;
  setSelectionRange(start: number, end: number): void;
};

/**
 * Masks an uncontrolled input in place, typically from `onInput`. The caret
 * stays after the same digit it followed, so editing mid-value works.
 */
export function applyInputMask(input: MaskableInput, mask: InputMask): void {
  const { value, selectionStart } = input;
  const masked = mask(value);
  if (masked === value) return;
  const digitsBefore =
    selectionStart === null
      ? masked.length
      : value.slice(0, selectionStart).replace(/\D/g, "").length;
  input.value = masked;
  if (selectionStart === null) return;
  let caret = 0;
  for (let seen = 0; caret < masked.length && seen < digitsBefore; caret++)
    if (/\d/.test(masked[caret] ?? "")) seen++;
  input.setSelectionRange(caret, caret);
}
