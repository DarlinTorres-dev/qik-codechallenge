import { Transform } from 'class-transformer';

/**
 * Trims surrounding whitespace BEFORE validation runs (ValidationPipe has `transform: true`),
 * so that a value made only of spaces becomes '' and is rejected by @IsNotEmpty().
 * Non-string values are left untouched for the type validators to reject.
 */
export const Trim = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));
