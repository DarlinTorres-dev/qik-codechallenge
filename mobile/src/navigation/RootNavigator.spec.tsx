import { NavigationContainer } from '@react-navigation/native';
import { render, screen, waitFor } from '@testing-library/react-native';
import * as AuthContext from '../auth/AuthContext';
import type { Session } from '../auth/session';
import { RootNavigator } from './RootNavigator';

jest.mock('../config', () => ({
  API_URL: 'http://api.test',
  GRAPHQL_URL: 'http://api.test/graphql',
}));

const session: Session = {
  accessToken: 'jwt',
  expiresAt: Number.MAX_SAFE_INTEGER,
  user: { id: 'u1', email: 'ana@example.com', fullName: 'Ana Pérez' },
};

function mountWith(status: AuthContext.AuthStatus, current: Session | null) {
  jest.spyOn(AuthContext, 'useAuth').mockReturnValue({
    status,
    session: current,
    signIn: jest.fn(),
    signUp: jest.fn(),
    signOut: jest.fn(),
  });
  return render(
    <NavigationContainer>
      <RootNavigator />
    </NavigationContainer>,
  );
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('RootNavigator (what each auth state is allowed to see)', () => {
  it('shows only a spinner while the stored session is being read', async () => {
    await mountWith('loading', null);

    expect(screen.getByLabelText('Cargando')).toBeTruthy();
    expect(screen.queryByText('Iniciar sesión')).toBeNull();
    expect(screen.queryByText('Mis cuentas')).toBeNull();
  });

  it('a signed-out user gets the login screen, never the accounts', async () => {
    await mountWith('signedOut', null);

    expect(screen.getByText('Qik Banco Digital')).toBeTruthy();
    expect(screen.getByLabelText('Correo electrónico')).toBeTruthy();
    expect(screen.queryByText(/Hola,/)).toBeNull();
  });

  it('a signed-in user gets the accounts area, never the login form', async () => {
    await mountWith('signedIn', session);

    expect(await screen.findByText('Hola, Ana Pérez')).toBeTruthy();
    expect(screen.queryByLabelText('Contraseña')).toBeNull();
  });

  it('"signed in" without a session object is treated as signed out', async () => {
    await mountWith('signedIn', null);

    expect(screen.getByLabelText('Correo electrónico')).toBeTruthy();
    expect(screen.queryByText(/Hola,/)).toBeNull();
  });

  it('signs the user out when the server rejects the token (real client, real link chain)', async () => {
    const signOut = jest.fn().mockResolvedValue(undefined);
    jest.spyOn(AuthContext, 'useAuth').mockReturnValue({
      status: 'signedIn',
      session,
      signIn: jest.fn(),
      signUp: jest.fn(),
      signOut,
    });
    const body = {
      data: null,
      errors: [{ message: 'jwt expired', extensions: { code: 'UNAUTHENTICATED' } }],
    };
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: () => Promise.resolve(JSON.stringify(body)),
      json: () => Promise.resolve(body),
    } as unknown as Response);

    await render(
      <NavigationContainer>
        <RootNavigator />
      </NavigationContainer>,
    );

    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/graphql');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer jwt');
    expect(screen.queryByText(/jwt expired/)).toBeNull(); // nothing from the server reaches the UI
  });
});
