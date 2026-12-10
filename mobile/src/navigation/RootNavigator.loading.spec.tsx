import { NavigationContainer } from '@react-navigation/native';
import { render, screen } from '@testing-library/react-native';
import * as AuthContext from '../auth/AuthContext';
import { colors } from '../ui/theme';
import { RootNavigator, SPLASH_MARK_SIZE } from './RootNavigator';

jest.mock('../config', () => ({
  API_URL: 'http://api.test',
  GRAPHQL_URL: 'http://api.test/graphql',
}));

function mountWith(status: AuthContext.AuthStatus) {
  jest.spyOn(AuthContext, 'useAuth').mockReturnValue({
    status,
    session: null,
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

describe('loading screen (while the stored session is read)', () => {
  it('shows the brand mark, at the size of the native splash', async () => {
    await mountWith('loading');

    const mark = screen.getByTestId('brand-mark');
    expect(mark.props.style).toMatchObject({ width: SPLASH_MARK_SIZE, height: SPLASH_MARK_SIZE });
  });

  it('is on white: the logo is designed for it, and its darkest blue would sink into navy', async () => {
    await mountWith('loading');

    const screenStyle = screen.getByTestId('brand-mark').parent?.props.style;
    expect(screenStyle).toMatchObject({ backgroundColor: colors.surface });
  });

  it('is decoration: it is not announced, and the spinner still has its name', async () => {
    await mountWith('loading');

    expect(screen.getByTestId('brand-mark').props.accessible).not.toBe(true);
    expect(screen.getByLabelText('Cargando')).toBeTruthy();
  });

  it('is not shown once the session is known', async () => {
    await mountWith('signedOut');

    expect(screen.queryByTestId('brand-mark')).toBeNull();
    expect(screen.getByLabelText('Correo electrónico')).toBeTruthy();
  });
});
