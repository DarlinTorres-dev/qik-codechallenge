import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import * as AuthContext from '../auth/AuthContext';
import { LoginScreen } from '../screens/LoginScreen';
import { RegisterScreen } from '../screens/RegisterScreen';
import { AuthLayout } from './AuthLayout';
import { BrandMark } from './BrandMark';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('BrandMark', () => {
  it('shows the logo on a white tile, 64 dp by default', async () => {
    await render(<BrandMark />);

    const logo = screen.getByTestId('brand-logo');
    expect(logo.props.style).toMatchObject({ width: 64 * 0.66, height: 64 * 0.66 });
    expect(logo.parent?.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ width: 64, height: 64 })]),
    );
  });

  it('can be made any size, keeping the same proportions', async () => {
    await render(<BrandMark size={100} />);

    expect(screen.getByTestId('brand-logo').props.style).toMatchObject({ width: 66, height: 66 });
  });

  it('is decoration: the title already says who it is', async () => {
    await render(<BrandMark />);

    expect(screen.getByTestId('brand-logo').props.accessible).not.toBe(true);
  });
});

describe('the sign-in screens show the logo', () => {
  function signedOut() {
    jest.spyOn(AuthContext, 'useAuth').mockReturnValue({
      status: 'signedOut',
      session: null,
      signIn: jest.fn(),
      signUp: jest.fn(),
      signOut: jest.fn(),
    });
  }
  const navigation = { navigate: jest.fn(), goBack: jest.fn() } as never;

  it('AuthLayout puts the logo above the title, with the form below', async () => {
    await render(
      <AuthLayout subtitle="Subtítulo" title="Título">
        <Text>formulario</Text>
      </AuthLayout>,
    );

    expect(screen.getByTestId('brand-logo')).toBeTruthy();
    expect(screen.getByText('Título')).toBeTruthy();
    expect(screen.getByText('Subtítulo')).toBeTruthy();
    expect(screen.getByText('formulario')).toBeTruthy();
  });

  it('AuthLayout centres the logo horizontally', async () => {
    await render(
      <AuthLayout subtitle="Subtítulo" title="Título">
        <Text>formulario</Text>
      </AuthLayout>,
    );

    const wrapper = screen.getByTestId('brand-logo').parent?.parent;
    expect(wrapper?.props.style).toMatchObject({ alignItems: 'center' });
  });

  it('AuthLayout centres the title and the subtitle too', async () => {
    await render(
      <AuthLayout subtitle="Subtítulo" title="Título">
        <Text>formulario</Text>
      </AuthLayout>,
    );

    expect(screen.getByText('Título').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ textAlign: 'center' })]),
    );
    expect(screen.getByText('Subtítulo').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ textAlign: 'center' })]),
    );
  });

  it('the login screen', async () => {
    signedOut();
    await render(
      <LoginScreen navigation={navigation} route={{ key: 'l', name: 'Login' } as never} />,
    );

    expect(screen.getByTestId('brand-logo')).toBeTruthy();
    expect(screen.getByText('Qik Banco Digital')).toBeTruthy();
  });

  it('the register screen', async () => {
    signedOut();
    await render(
      <RegisterScreen navigation={navigation} route={{ key: 'r', name: 'Register' } as never} />,
    );

    expect(screen.getByTestId('brand-logo')).toBeTruthy();
  });
});
