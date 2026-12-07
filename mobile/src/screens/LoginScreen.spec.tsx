import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AuthApiError } from '../auth/auth-api';
import * as AuthContext from '../auth/AuthContext';
import { LoginScreen } from './LoginScreen';

function setup(signIn = jest.fn().mockResolvedValue(undefined)) {
  jest.spyOn(AuthContext, 'useAuth').mockReturnValue({
    status: 'signedOut',
    session: null,
    signIn,
    signUp: jest.fn(),
    signOut: jest.fn(),
  });
  const navigation = { navigate: jest.fn(), goBack: jest.fn() };
  const route = { key: 'Login', name: 'Login' as const };
  return {
    signIn,
    navigation,
    render: () => render(<LoginScreen navigation={navigation as never} route={route as never} />),
  };
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('LoginScreen', () => {
  it('shows what is missing and does not call the server when the form is empty', async () => {
    const { signIn, render: mount } = setup();
    await mount();

    await fireEvent.press(screen.getByRole('button', { name: 'Iniciar sesión' }));

    expect(screen.getByText('Ingresa tu correo electrónico.')).toBeTruthy();
    expect(screen.getByText('Ingresa tu contraseña.')).toBeTruthy();
    expect(signIn).not.toHaveBeenCalled();
  });

  it('rejects a malformed email locally', async () => {
    const { signIn, render: mount } = setup();
    await mount();

    await fireEvent.changeText(screen.getByLabelText('Correo electrónico'), 'not-an-email');
    await fireEvent.changeText(screen.getByLabelText('Contraseña'), 'whatever');
    await fireEvent.press(screen.getByRole('button', { name: 'Iniciar sesión' }));

    expect(screen.getByText('Ingresa un correo electrónico válido.')).toBeTruthy();
    expect(signIn).not.toHaveBeenCalled();
  });

  it('signs in with the trimmed email and the password exactly as typed', async () => {
    const { signIn, render: mount } = setup();
    await mount();

    await fireEvent.changeText(screen.getByLabelText('Correo electrónico'), '  ana@example.com ');
    await fireEvent.changeText(screen.getByLabelText('Contraseña'), ' pass with spaces ');
    await fireEvent.press(screen.getByRole('button', { name: 'Iniciar sesión' }));

    await waitFor(() =>
      expect(signIn).toHaveBeenCalledWith('ana@example.com', ' pass with spaces '),
    );
  });

  it('hides the password while typing', async () => {
    await setup().render();

    expect(screen.getByLabelText('Contraseña').props.secureTextEntry).toBe(true);
  });

  it('shows our own message for wrong credentials and lets the user retry', async () => {
    const signIn = jest.fn().mockRejectedValue(new AuthApiError('INVALID_CREDENTIALS'));
    await setup(signIn).render();
    await fireEvent.changeText(screen.getByLabelText('Correo electrónico'), 'ana@example.com');
    await fireEvent.changeText(screen.getByLabelText('Contraseña'), 'wrong-pass');

    await fireEvent.press(screen.getByRole('button', { name: 'Iniciar sesión' }));

    expect(await screen.findByText('Correo o contraseña incorrectos.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Iniciar sesión' })).toBeEnabled();
  });

  it('shows a connection message when the server cannot be reached', async () => {
    const signIn = jest.fn().mockRejectedValue(new AuthApiError('NETWORK'));
    await setup(signIn).render();
    await fireEvent.changeText(screen.getByLabelText('Correo electrónico'), 'ana@example.com');
    await fireEvent.changeText(screen.getByLabelText('Contraseña'), 'secret-pass');

    await fireEvent.press(screen.getByRole('button', { name: 'Iniciar sesión' }));

    expect(await screen.findByText(/No se pudo conectar/)).toBeTruthy();
  });

  it('never shows raw error text from anywhere else', async () => {
    const signIn = jest.fn().mockRejectedValue(new Error('SQL: relation "users" does not exist'));
    await setup(signIn).render();
    await fireEvent.changeText(screen.getByLabelText('Correo electrónico'), 'ana@example.com');
    await fireEvent.changeText(screen.getByLabelText('Contraseña'), 'secret-pass');

    await fireEvent.press(screen.getByRole('button', { name: 'Iniciar sesión' }));

    expect(
      await screen.findByText('Ocurrió un error inesperado. Inténtalo de nuevo.'),
    ).toBeTruthy();
    expect(screen.queryByText(/SQL/)).toBeNull();
  });

  it('ignores a second tap while the first request is running (no double submit)', async () => {
    let finish: () => void = () => undefined;
    const signIn = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await setup(signIn).render();
    await fireEvent.changeText(screen.getByLabelText('Correo electrónico'), 'ana@example.com');
    await fireEvent.changeText(screen.getByLabelText('Contraseña'), 'secret-pass');

    await fireEvent.press(screen.getByRole('button', { name: 'Iniciar sesión' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Iniciar sesión' }));

    expect(signIn).toHaveBeenCalledTimes(1);
    finish();
  });

  it('goes to the registration screen', async () => {
    const { navigation, render: mount } = setup();
    await mount();

    await fireEvent.press(screen.getByRole('button', { name: 'Crear una cuenta' }));

    expect(navigation.navigate).toHaveBeenCalledWith('Register');
  });
});
