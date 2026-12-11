export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;
export const PASSWORD_COMPLEXITY_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/;

export const PASSWORD_VALIDATION_MESSAGES = {
  maxLength: `Password must not exceed ${PASSWORD_MAX_LENGTH} characters`,
  minLength: `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`,
  complexity:
    'Password must contain at least one uppercase letter, one lowercase letter, and one number',
} as const;
