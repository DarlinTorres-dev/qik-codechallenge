import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LoginDto, RegisterDto } from './auth.dto';

const validRegistration = {
  email: 'ana@example.com',
  password: 'correct-horse-battery',
  fullName: 'Ana Pérez',
};

async function failingFields<T extends object>(cls: new () => T, plain: object): Promise<string[]> {
  const errors = await validate(plainToInstance(cls, plain));
  return errors.map((error) => error.property);
}

describe('RegisterDto', () => {
  it('accepts a valid registration', async () => {
    expect(await failingFields(RegisterDto, validRegistration)).toEqual([]);
  });

  describe('fullName', () => {
    it('is trimmed before validation and persistence', () => {
      const dto = plainToInstance(RegisterDto, { ...validRegistration, fullName: '  Ana Pérez  ' });

      expect(dto.fullName).toBe('Ana Pérez');
    });

    it.each([
      ['spaces only', '     '],
      ['an empty string', ''],
      ['tabs and newlines only', '\t\n \r'],
    ])('is rejected when it is %s', async (_label, fullName) => {
      expect(await failingFields(RegisterDto, { ...validRegistration, fullName })).toEqual([
        'fullName',
      ]);
    });

    it('is rejected when it is not a string', async () => {
      expect(await failingFields(RegisterDto, { ...validRegistration, fullName: 42 })).toEqual([
        'fullName',
      ]);
    });

    it('is rejected beyond 120 characters (after trimming)', async () => {
      expect(
        await failingFields(RegisterDto, { ...validRegistration, fullName: 'x'.repeat(121) }),
      ).toEqual(['fullName']);
    });
  });

  describe('password (bcrypt reads only the first 72 BYTES)', () => {
    it.each([
      ['72 ASCII characters (72 bytes)', 'a'.repeat(72), true],
      ['73 ASCII characters (73 bytes)', 'a'.repeat(73), false],
      ['36 two-byte characters (72 bytes)', 'é'.repeat(36), true],
      ['37 two-byte characters (74 bytes, only 37 chars)', 'é'.repeat(37), false],
      ['24 three-byte characters (72 bytes)', '€'.repeat(24), true],
      ['25 three-byte characters (75 bytes)', '€'.repeat(25), false],
      ['20 emoji (80 bytes, only 20 chars)', '😀'.repeat(20), false],
      ['18 emoji (72 bytes)', '😀'.repeat(18), true],
    ])('%s -> valid: %s', async (_label, password, valid) => {
      const failing = await failingFields(RegisterDto, { ...validRegistration, password });

      expect(failing).toEqual(valid ? [] : ['password']);
    });

    it('still requires at least 8 characters', async () => {
      expect(await failingFields(RegisterDto, { ...validRegistration, password: 'short' })).toEqual(
        ['password'],
      );
    });
  });
});

describe('LoginDto', () => {
  it('accepts any non-empty password up to 72 bytes, without a minimum length', async () => {
    expect(await failingFields(LoginDto, { email: 'ana@example.com', password: 'x' })).toEqual([]);
  });

  it('rejects a password over 72 bytes', async () => {
    expect(
      await failingFields(LoginDto, { email: 'ana@example.com', password: '😀'.repeat(19) }),
    ).toEqual(['password']);
  });

  it('rejects an empty password', async () => {
    expect(await failingFields(LoginDto, { email: 'ana@example.com', password: '' })).toEqual([
      'password',
    ]);
  });
});
