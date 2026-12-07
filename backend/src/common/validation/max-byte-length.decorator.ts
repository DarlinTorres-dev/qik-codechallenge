import { buildMessage, ValidateBy, type ValidationOptions } from 'class-validator';

/**
 * Limits a string by its size in UTF-8 BYTES, not characters. Needed for bcrypt, which only
 * reads the first 72 bytes: a 40-emoji password is 160 bytes and would be silently truncated.
 */
export function MaxByteLength(max: number, options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'maxByteLength',
      constraints: [max],
      validator: {
        validate: (value: unknown): boolean =>
          typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= max,
        defaultMessage: buildMessage(
          (eachPrefix) => `${eachPrefix}$property must not exceed $constraint1 bytes (UTF-8)`,
          options,
        ),
      },
    },
    options,
  );
}
