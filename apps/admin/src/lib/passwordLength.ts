import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_VERIFY_MAX_LENGTH,
} from "@entrelacos/contracts";

const tooLong = (max: number) =>
  `A senha pode ter no máximo ${max} caracteres.`;

export const newPasswordHint = `Use de ${PASSWORD_MIN_LENGTH} a ${PASSWORD_MAX_LENGTH} caracteres.`;

/** Visible message for a password being set, or null when its length fits. */
export function newPasswordLengthError(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH)
    return `A senha precisa ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`;
  if (password.length > PASSWORD_MAX_LENGTH)
    return tooLong(PASSWORD_MAX_LENGTH);
  return null;
}

/** Visible message for an existing password that no account can hold. */
export function currentPasswordLengthError(password: string): string | null {
  return password.length > PASSWORD_VERIFY_MAX_LENGTH
    ? tooLong(PASSWORD_VERIFY_MAX_LENGTH)
    : null;
}
