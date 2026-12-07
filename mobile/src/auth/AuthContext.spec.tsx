import { act, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { AuthProvider, type AuthContextValue, useAuth } from './AuthContext';
import { AuthApiError, type AuthApi } from './auth-api';
import type { Session } from './session';
import type { SessionStorage } from './session-storage';

const NOW = 1_000_000;
const valid: Session = {
  accessToken: 'jwt-1',
  expiresAt: NOW + 3_600_000,
  user: { id: 'u1', email: 'ana@example.com', fullName: 'Ana' },
};

function fakeStorage(initial: Session | null): jest.Mocked<SessionStorage> {
  return {
    load: jest.fn().mockResolvedValue(initial),
    save: jest.fn().mockResolvedValue(undefined),
    clear: jest.fn().mockResolvedValue(undefined),
  };
}

function fakeApi(): jest.Mocked<AuthApi> {
  return {
    login: jest.fn().mockResolvedValue(valid),
    register: jest.fn().mockResolvedValue(valid),
  };
}

async function setup(storage: SessionStorage, api: AuthApi = fakeApi()) {
  const ref: { current: AuthContextValue | null } = { current: null };
  function Probe() {
    const auth = useAuth();
    ref.current = auth;
    return <Text testID="status">{auth.status}</Text>;
  }
  await render(
    <AuthProvider api={api} now={() => NOW} storage={storage}>
      <Probe />
    </AuthProvider>,
  );
  return {
    auth: () => ref.current as AuthContextValue,
    status: () => screen.getByTestId('status').props.children as string,
  };
}

describe('AuthProvider', () => {
  it('is loading until the stored session has been read, then signed out when there is none', async () => {
    let release: (value: Session | null) => void = () => undefined;
    const storage = fakeStorage(null);
    storage.load.mockReturnValue(
      new Promise<Session | null>((resolve) => {
        release = resolve;
      }),
    );
    const { status } = await setup(storage);

    expect(status()).toBe('loading');
    await act(async () => {
      release(null);
    });
    expect(status()).toBe('signedOut');
  });

  it('restores a stored, still valid session', async () => {
    const { status, auth } = await setup(fakeStorage(valid));

    await waitFor(() => expect(status()).toBe('signedIn'));
    expect(auth().session).toEqual(valid);
  });

  it('discards (and erases) an expired stored session', async () => {
    const expired = { ...valid, expiresAt: NOW - 1 };
    const storage = fakeStorage(expired);
    const { status, auth } = await setup(storage);

    await waitFor(() => expect(status()).toBe('signedOut'));
    expect(auth().session).toBeNull();
    expect(storage.clear).toHaveBeenCalled();
  });

  it('treats a session about to expire (inside the skew) as expired', async () => {
    const almost = { ...valid, expiresAt: NOW + 10_000 };
    const { status } = await setup(fakeStorage(almost));

    await waitFor(() => expect(status()).toBe('signedOut'));
  });

  it('signIn calls the API, stores the session securely and signs in', async () => {
    const storage = fakeStorage(null);
    const api = fakeApi();
    const { status, auth } = await setup(storage, api);
    await waitFor(() => expect(status()).toBe('signedOut'));

    await act(() => auth().signIn('ana@example.com', 'secret-pass'));

    expect(api.login).toHaveBeenCalledWith('ana@example.com', 'secret-pass');
    expect(storage.save).toHaveBeenCalledWith(valid);
    expect(status()).toBe('signedIn');
    expect(auth().session).toEqual(valid);
  });

  it('signUp registers, stores the session and signs in', async () => {
    const storage = fakeStorage(null);
    const api = fakeApi();
    const { status, auth } = await setup(storage, api);
    await waitFor(() => expect(status()).toBe('signedOut'));

    await act(() => auth().signUp('ana@example.com', 'secret-pass', 'Ana'));

    expect(api.register).toHaveBeenCalledWith('ana@example.com', 'secret-pass', 'Ana');
    expect(status()).toBe('signedIn');
  });

  it('a failed sign-in propagates the error and leaves the user signed out, storing nothing', async () => {
    const storage = fakeStorage(null);
    const api = fakeApi();
    api.login.mockRejectedValue(new AuthApiError('INVALID_CREDENTIALS'));
    const { status, auth } = await setup(storage, api);
    await waitFor(() => expect(status()).toBe('signedOut'));

    await act(async () => {
      await expect(auth().signIn('ana@example.com', 'wrong')).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
      });
    });

    expect(status()).toBe('signedOut');
    expect(storage.save).not.toHaveBeenCalled();
  });

  it('still signs in for this run if the keystore cannot be written', async () => {
    const storage = fakeStorage(null);
    storage.save.mockRejectedValue(new Error('keystore full'));
    const { status, auth } = await setup(storage);
    await waitFor(() => expect(status()).toBe('signedOut'));

    await act(() => auth().signIn('ana@example.com', 'secret-pass'));

    expect(status()).toBe('signedIn');
  });

  it('signOut drops the session from memory and from secure storage', async () => {
    const storage = fakeStorage(valid);
    const { status, auth } = await setup(storage);
    await waitFor(() => expect(status()).toBe('signedIn'));

    await act(() => auth().signOut());

    expect(status()).toBe('signedOut');
    expect(auth().session).toBeNull();
    expect(storage.clear).toHaveBeenCalled();
  });

  it('signs out by itself when the token is about to expire', async () => {
    jest.useFakeTimers();
    try {
      const storage = fakeStorage({ ...valid, expiresAt: NOW + 60_000 }); // 30 s of validity after the skew
      const { status } = await setup(storage);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      expect(status()).toBe('signedIn');

      await act(async () => {
        await jest.advanceTimersByTimeAsync(31_000);
      });

      expect(status()).toBe('signedOut');
      expect(storage.clear).toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('useAuth outside the provider is a programming error', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    function Orphan() {
      useAuth();
      return null;
    }

    await expect(render(<Orphan />)).rejects.toThrow(/AuthProvider/);
    spy.mockRestore();
  });
});
