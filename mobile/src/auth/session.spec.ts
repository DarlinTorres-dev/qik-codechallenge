import { isExpired, isSession, type Session } from './session';

const session: Session = {
  accessToken: 'token',
  expiresAt: 1_000_000,
  user: { id: 'u1', email: 'ana@example.com', fullName: 'Ana' },
};

describe('isExpired', () => {
  it('is valid well before expiry', () => {
    expect(isExpired(session, 900_000)).toBe(false);
  });

  it('is expired slightly BEFORE the real expiry (30 s skew), never sending a dying token', () => {
    expect(isExpired(session, 969_999)).toBe(false);
    expect(isExpired(session, 970_000)).toBe(true);
  });

  it('is expired after the expiry', () => {
    expect(isExpired(session, 2_000_000)).toBe(true);
  });
});

describe('isSession', () => {
  it('accepts a well-formed session', () => {
    expect(isSession(session)).toBe(true);
  });

  it.each([
    null,
    'text',
    42,
    {},
    { ...session, accessToken: '' },
    { ...session, accessToken: 5 },
    { ...session, expiresAt: '1000' },
    { ...session, expiresAt: Number.NaN },
    { ...session, user: null },
    { ...session, user: { id: 'u1' } },
  ])('rejects %j', (value) => {
    expect(isSession(value)).toBe(false);
  });
});
