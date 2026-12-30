import {
  registerDecorator,
  type ValidationOptions,
  type ValidationArguments,
} from 'class-validator';

export function isSafeMediaUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500) return false;
  // Reject control characters and embedded whitespace without control-regex
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return false;
  }

  try {
    const parsed = new URL(trimmed);
    const allowedProtocols =
      process.env.NODE_ENV === 'production' ? ['https:'] : ['https:', 'http:'];
    return allowedProtocols.includes(parsed.protocol) && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function IsSafeMediaUrl(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      propertyName,
      name: 'isSafeMediaUrl',
      options: validationOptions,
      target: object.constructor,
      validator: {
        validate(value: unknown) {
          return isSafeMediaUrl(value);
        },
        defaultMessage(args: ValidationArguments) {
          return `${args.property} must be a valid HTTPS URL`;
        },
      },
    });
  };
}
