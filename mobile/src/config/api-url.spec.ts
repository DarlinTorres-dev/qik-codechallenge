import { resolveApiUrl } from './api-url';

const dev = { allowInsecureHttp: true, platform: 'ios' };

describe('resolveApiUrl', () => {
  it('uses the explicit EXPO_PUBLIC_API_URL first, without a trailing slash', () => {
    expect(
      resolveApiUrl({ ...dev, envUrl: 'https://api.qik.example/', hostUri: '192.168.1.5:8081' }),
    ).toBe('https://api.qik.example');
  });

  it('on a real phone, reaches the PC that serves the bundle by its LAN address (not localhost)', () => {
    expect(resolveApiUrl({ ...dev, hostUri: '192.168.1.20:8081' })).toBe(
      'http://192.168.1.20:3000',
    );
  });

  it('falls back to localhost on the iOS simulator and the web', () => {
    expect(resolveApiUrl({ ...dev, platform: 'ios' })).toBe('http://localhost:3000');
    expect(resolveApiUrl({ ...dev, platform: 'web' })).toBe('http://localhost:3000');
  });

  it('falls back to the emulator alias on Android', () => {
    expect(resolveApiUrl({ ...dev, platform: 'android' })).toBe('http://10.0.2.2:3000');
  });

  it('ignores a blank override', () => {
    expect(resolveApiUrl({ ...dev, envUrl: '   ', hostUri: '10.0.0.7:8081' })).toBe(
      'http://10.0.0.7:3000',
    );
  });

  it('keeps a path prefix of the override', () => {
    expect(resolveApiUrl({ ...dev, envUrl: 'https://qik.example/api/' })).toBe(
      'https://qik.example/api',
    );
  });

  it.each(['not a url', 'ftp://example.com', 'javascript:alert(1)'])('rejects %s', (envUrl) => {
    expect(() => resolveApiUrl({ ...dev, envUrl })).toThrow();
  });

  it('refuses plain http in a release build, even for the default address', () => {
    const release = { allowInsecureHttp: false, platform: 'ios' };

    expect(() => resolveApiUrl({ ...release, envUrl: 'http://api.qik.example' })).toThrow(/https/);
    expect(() => resolveApiUrl({ ...release, hostUri: '192.168.1.20:8081' })).toThrow(/https/);
    expect(resolveApiUrl({ ...release, envUrl: 'https://api.qik.example' })).toBe(
      'https://api.qik.example',
    );
  });
});
