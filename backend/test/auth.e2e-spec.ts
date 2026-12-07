import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp, httpServer, resetDatabase } from './helpers/create-app';
import { decodeJwt } from './helpers/tokens';

interface SessionBody {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user: { id: string; email: string; fullName: string; createdAt: string };
}

const credentials = { email: 'ana@example.com', password: 'correct-horse-battery' };
const registration = { ...credentials, fullName: 'Ana Pérez' };

describe('Auth (REST, real PostgreSQL)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp();
  });

  beforeEach(async () => {
    await resetDatabase(app);
  });

  afterAll(async () => {
    await app.close();
  });

  const register = (body: object = registration) =>
    request(httpServer(app)).post('/auth/register').send(body);
  const login = (body: object = credentials) =>
    request(httpServer(app)).post('/auth/login').send(body);

  describe('POST /auth/register', () => {
    it('creates the user and returns a session without any credential material', async () => {
      const response = await register().expect(201);
      const body = response.body as SessionBody;

      expect(body).toMatchObject({
        tokenType: 'Bearer',
        expiresIn: 3600,
        user: { email: 'ana@example.com', fullName: 'Ana Pérez' },
      });
      expect(body.accessToken).toEqual(expect.any(String));
      expect(Object.keys(body.user).sort()).toEqual(['createdAt', 'email', 'fullName', 'id']);
      const raw = JSON.stringify(response.body);
      expect(raw).not.toContain(credentials.password);
      expect(raw).not.toMatch(/hash|\$2[aby]\$/i);
    });

    it('stores only a bcrypt hash, never the plaintext password', async () => {
      await register().expect(201);

      const rows: { password_hash: string }[] = await app
        .get(DataSource)
        .query('SELECT password_hash FROM users');

      expect(rows).toHaveLength(1);
      expect(rows[0]?.password_hash).not.toContain(credentials.password);
      expect(rows[0]?.password_hash).toMatch(/^\$2[aby]\$04\$/); // cost 4 in tests
    });

    it('stores the email in lowercase', async () => {
      const response = await register({ ...registration, email: 'Ana@Example.COM' }).expect(201);

      expect((response.body as SessionBody).user.email).toBe('ana@example.com');
    });

    it('trims the full name before persisting it', async () => {
      const response = await register({ ...registration, fullName: '   Ana Pérez  ' }).expect(201);

      expect((response.body as SessionBody).user.fullName).toBe('Ana Pérez');
      const rows: { full_name: string }[] = await app
        .get(DataSource)
        .query('SELECT full_name FROM users');
      expect(rows[0]?.full_name).toBe('Ana Pérez');
    });

    it('accepts a multibyte password of exactly 72 bytes and uses ALL of it', async () => {
      const password = 'é'.repeat(36); // 36 characters, 72 bytes
      await register({ ...registration, password }).expect(201);

      await login({ email: credentials.email, password }).expect(200);
      // The last character matters: a silently truncated password would still match.
      await login({ email: credentials.email, password: `${'é'.repeat(35)}e` }).expect(401);
    });

    it('rejects an email with surrounding whitespace (validation runs before normalization)', async () => {
      await register({ ...registration, email: '  ana@example.com ' }).expect(400);
    });

    it('rejects a duplicate email with 409, also when only the case differs', async () => {
      await register().expect(201);

      const same = await register().expect(409);
      const otherCase = await register({ ...registration, email: 'ANA@example.com' }).expect(409);

      expect(same.body).toEqual({
        statusCode: 409,
        code: 'EMAIL_ALREADY_REGISTERED',
        message: 'An account with this email already exists',
      });
      expect(otherCase.body).toEqual(same.body);
    });

    it('lets exactly one of many concurrent registrations of the same email win', async () => {
      const responses = await Promise.all(Array.from({ length: 10 }, () => register()));

      const statuses = responses.map((response) => response.status);
      expect(statuses.filter((status) => status === 201)).toHaveLength(1);
      expect(statuses.filter((status) => status === 409)).toHaveLength(9);
      const rows: { count: string }[] = await app
        .get(DataSource)
        .query('SELECT count(*) FROM users');
      expect(rows[0]?.count).toBe('1');
    });

    it.each([
      ['an invalid email', { email: 'not-an-email' }],
      ['a password shorter than 8 characters', { password: 'short' }],
      ['a password longer than 72 bytes (bcrypt limit)', { password: 'x'.repeat(73) }],
      ['a multibyte password over 72 bytes (37 x é = 74 bytes)', { password: 'é'.repeat(37) }],
      ['an emoji password over 72 bytes (20 x 😀 = 80 bytes)', { password: '😀'.repeat(20) }],
      ['an empty full name', { fullName: '' }],
      ['a full name made only of spaces', { fullName: '      ' }],
      ['a client-supplied id', { id: '00000000-0000-0000-0000-000000000001' }],
      ['an unknown property', { role: 'admin' }],
    ])('rejects %s with 400', async (_label, override) => {
      await register({ ...registration, ...override }).expect(400);

      const rows: { count: string }[] = await app
        .get(DataSource)
        .query('SELECT count(*) FROM users');
      expect(rows[0]?.count).toBe('0');
    });
  });

  describe('database constraints (independent of application code)', () => {
    it('rejects a duplicate email and an uppercase email even with raw SQL', async () => {
      const db = app.get(DataSource);
      const insert = (email: string) =>
        db.query(
          `INSERT INTO users (email, password_hash, full_name) VALUES ($1, 'x', 'Raw User')`,
          [email],
        );
      await insert('raw@example.com');

      await expect(insert('raw@example.com')).rejects.toMatchObject({
        driverError: { code: '23505' }, // unique_violation
      });
      await expect(insert('Raw2@example.com')).rejects.toMatchObject({
        driverError: { code: '23514' }, // check_violation (CK_users_email_lowercase)
      });
    });
  });

  describe('POST /auth/login', () => {
    beforeEach(async () => {
      await register().expect(201);
    });

    it('returns a session with an HS256 token that expires in 1 hour and carries only the user id', async () => {
      const response = await login().expect(200);
      const body = response.body as SessionBody;

      const { header, payload } = decodeJwt(body.accessToken);
      expect(header).toMatchObject({ alg: 'HS256', typ: 'JWT' });
      expect(payload.sub).toBe(body.user.id);
      expect(Number(payload.exp) - Number(payload.iat)).toBe(3600);
      expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'sub']);
      expect(JSON.stringify(response.body)).not.toMatch(/hash|\$2[aby]\$/i);
    });

    it('is case-insensitive on the email', async () => {
      await login({ ...credentials, email: 'ANA@EXAMPLE.COM' }).expect(200);
    });

    it('answers a wrong password and an unknown email with the exact same 401', async () => {
      const wrongPassword = await login({ ...credentials, password: 'wrong-password' }).expect(401);
      const unknownEmail = await login({
        email: 'ghost@example.com',
        password: 'whatever-123',
      }).expect(401);

      expect(wrongPassword.body).toEqual({
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      });
      expect(unknownEmail.body).toEqual(wrongPassword.body);
    });

    it('rejects malformed bodies and unknown properties with 400', async () => {
      await login({ email: 'ana@example.com' }).expect(400);
      await login({ ...credentials, isAdmin: true }).expect(400);
    });
  });

  describe('rate limiting', () => {
    it('answers 429 once the per-IP limit on the auth endpoints is exceeded', async () => {
      const limited = await createApp((builder) =>
        // 'THROTTLER:MODULE_OPTIONS' is the injection token of the throttler configuration.
        builder.overrideProvider('THROTTLER:MODULE_OPTIONS').useValue([{ limit: 3, ttl: 60_000 }]),
      );

      const statuses: number[] = [];
      for (let attempt = 0; attempt < 5; attempt++) {
        const response = await request(httpServer(limited)).post('/auth/login').send(credentials);
        statuses.push(response.status);
      }

      expect(statuses).toEqual([401, 401, 401, 429, 429]);
      await limited.close();
    });
  });
});
