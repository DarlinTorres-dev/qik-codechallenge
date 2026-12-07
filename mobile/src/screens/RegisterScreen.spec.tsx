import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AuthApiError } from '../auth/auth-api';
import * as AuthContext from '../auth/AuthContext';
import { RegisterScreen } from './RegisterScreen';

function setup(signUp = jest.fn().mockResolvedValue(undefined)) {
  jest.spyOn(AuthContext, 'useAuth').mockReturnValue({
    status: 'signedOut',
    session: null,
    signIn: jest.fn(),
    signUp,
    signOut: jest.fn(),
  });
  const navigation = { navigate: jest.fn(), goBack: jest.fn() };
  const route = { key: 'Register', name: 'Register' as const };
  return {
    signUp,
    navigation,
    mount: () => render(<RegisterScreen navigation={navigation as never} route={route as never} />),
  };
}

const fill = async (name: string, email: string, password: string) => {
  await fireEvent.changeText(screen.getByLabelText('Nombre completo'), name);
  await fireEvent.changeText(screen.getByLabelText('Correo electrónico'), email);
  await fireEvent.changeText(screen.getByLabelText('Contraseña'), password);
};

afterEach(() => {
  jest.restoreAllMocks();
});

describe('RegisterScreen', () => {
  it('validates every field before calling the server', async () => {
    const { signUp, mount } = setup();
    await mount();

    await fireEvent.press(screen.getByRole('button', { name: 'Registrarme' }));

    expect(screen.getByText('Ingresa tu nombre.')).toBeTruthy();
    expect(screen.getByText('Ingresa tu correo electrónico.')).toBeTruthy();
    expect(screen.getByText(/al menos 8 caracteres/)).toBeTruthy();
    expect(signUp).not.toHaveBeenCalled();
  });

  it('rejects a short password', async () => {
    const { signUp, mount } = setup();
    await mount();
    await fill('Ana Pérez', 'ana@example.com', '1234567');

    await fireEvent.press(screen.getByRole('button', { name: 'Registrarme' }));

    expect(screen.getByText(/al menos 8 caracteres/)).toBeTruthy();
    expect(signUp).not.toHaveBeenCalled();
  });

  it('registers with trimmed name and email', async () => {
    const { signUp, mount } = setup();
    await mount();
    await fill('  Ana Pérez  ', ' ana@example.com ', 'correct-horse');

    await fireEvent.press(screen.getByRole('button', { name: 'Registrarme' }));

    await waitFor(() =>
      expect(signUp).toHaveBeenCalledWith('ana@example.com', 'correct-horse', 'Ana Pérez'),
    );
  });

  it('explains that the email is already registered', async () => {
    const { mount } = setup(
      jest.fn().mockRejectedValue(new AuthApiError('EMAIL_ALREADY_REGISTERED')),
    );
    await mount();
    await fill('Ana Pérez', 'ana@example.com', 'correct-horse');

    await fireEvent.press(screen.getByRole('button', { name: 'Registrarme' }));

    expect(
      await screen.findByText('Ya existe una cuenta con ese correo electrónico.'),
    ).toBeTruthy();
  });

  it('tells the user to wait when rate limited', async () => {
    const { mount } = setup(jest.fn().mockRejectedValue(new AuthApiError('RATE_LIMITED')));
    await mount();
    await fill('Ana Pérez', 'ana@example.com', 'correct-horse');

    await fireEvent.press(screen.getByRole('button', { name: 'Registrarme' }));

    expect(await screen.findByText(/Demasiados intentos/)).toBeTruthy();
  });

  it('goes back to the login screen', async () => {
    const { navigation, mount } = setup();
    await mount();

    await fireEvent.press(screen.getByRole('button', { name: 'Ya tengo una cuenta' }));

    expect(navigation.goBack).toHaveBeenCalled();
  });
});
