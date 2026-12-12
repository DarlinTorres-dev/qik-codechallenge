import type { INestApplication } from '@nestjs/common';
import { applyTrustProxy } from './app.setup';

/** A stand-in for the Express-backed Nest app: only `set` matters to applyTrustProxy. */
const fakeApp = () => {
  const set = jest.fn();
  return { app: { set } as unknown as INestApplication, set };
};

describe('applyTrustProxy', () => {
  it('trusts no proxy by default (0): Express is left untouched, so X-Forwarded-For is ignored', () => {
    const { app, set } = fakeApp();

    applyTrustProxy(app, 0);

    expect(set).not.toHaveBeenCalled();
  });

  it('trusts exactly N proxy hops when configured', () => {
    const { app, set } = fakeApp();

    applyTrustProxy(app, 1);

    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith('trust proxy', 1);
  });

  it('passes a hop COUNT, never `true` (which would trust the client-controlled leftmost entry)', () => {
    const { app, set } = fakeApp();

    applyTrustProxy(app, 2);

    expect(set).toHaveBeenCalledWith('trust proxy', 2);
    expect(set).not.toHaveBeenCalledWith('trust proxy', true);
  });
});
