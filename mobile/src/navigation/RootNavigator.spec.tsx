import { NavigationContainer } from '@react-navigation/native';
import { render, screen } from '@testing-library/react-native';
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
});
