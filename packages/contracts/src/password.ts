/** Bounds for a password a user sets (NIST SP 800-63B allows at least 64). */
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 128;
/**
 * Bound for checking an existing password. Larger than the new-password limit
 * because accounts may already hold passwords up to better-auth's 200.
 */
export const PASSWORD_VERIFY_MAX_LENGTH = 200;
