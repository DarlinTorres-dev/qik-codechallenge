import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import {
  createFakeServer,
  graphQlFailure,
  type Handler,
  renderWithServer,
} from '../testing/fake-server';
import { CreateAccountScreen } from './CreateAccountScreen';

const created = {
  data: {
    createAccount: {
      __typename: 'AccountDto',
      id: 'a9',
      accountNumber: '123456789012',
      name: 'Ahorros del hogar',
      type: 'SAVINGS',
      currency: 'DOP',
      balance: '0',
      status: 'ACTIVE',
    },
  },
};

const navigation = { goBack: jest.fn() };

async function mount(handler: Handler) {
  const server = createFakeServer({ CreateAccount: handler });
  await renderWithServer(
    <CreateAccountScreen
      navigation={navigation as never}
      route={{ key: 'c', name: 'CreateAccount' }}
    />,
    server,
  );
  return server;
}

beforeEach(() => navigation.goBack.mockClear());

describe('CreateAccountScreen', () => {
  it('requires a name and does not call the server without one', async () => {
    const server = await mount(() => created);

    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(screen.getByText('Ingresa un nombre para la cuenta.')).toBeTruthy();
    expect(server.calls).toHaveLength(0);
  });

  it('rejects a blank name made of spaces', async () => {
    const server = await mount(() => created);
    await fireEvent.changeText(screen.getByLabelText('Nombre de la cuenta'), '    ');

    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(screen.getByText('Ingresa un nombre para la cuenta.')).toBeTruthy();
    expect(server.calls).toHaveLength(0);
  });

  it('rejects a name longer than 60 characters', async () => {
    const server = await mount(() => created);
    await fireEvent.changeText(screen.getByLabelText('Nombre de la cuenta'), 'x'.repeat(61));

    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(screen.getByText('El nombre no puede superar 60 caracteres.')).toBeTruthy();
    expect(server.calls).toHaveLength(0);
  });

  it('creates a savings account in pesos by default, with the trimmed name, and goes back', async () => {
    const server = await mount(() => created);
    await fireEvent.changeText(
      screen.getByLabelText('Nombre de la cuenta'),
      '  Ahorros del hogar  ',
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuenta' }));

    await waitFor(() => expect(navigation.goBack).toHaveBeenCalledTimes(1));
    expect(server.callsOf('CreateAccount')[0]).toEqual({
      input: { name: 'Ahorros del hogar', type: 'SAVINGS', currency: 'DOP' },
    });
  });

  it('creates a checking account in dollars when chosen', async () => {
    const server = await mount(() => created);
    await fireEvent.changeText(screen.getByLabelText('Nombre de la cuenta'), 'Negocio');
    await fireEvent.press(screen.getByRole('radio', { name: 'Corriente' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Dólares (USD)' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuenta' }));

    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(server.callsOf('CreateAccount')[0]).toEqual({
      input: { name: 'Negocio', type: 'CHECKING', currency: 'USD' },
    });
  });

  it('shows a message and stays on the form when the server refuses', async () => {
    await mount(() => graphQlFailure('RATE_LIMITED'));
    await fireEvent.changeText(screen.getByLabelText('Nombre de la cuenta'), 'Otra');

    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(await screen.findByText(/Demasiadas operaciones/)).toBeTruthy();
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Crear cuenta' })).toBeEnabled();
  });

  it('shows a connection message when the server cannot be reached', async () => {
    await mount(() => {
      throw new Error('Network request failed');
    });
    await fireEvent.changeText(screen.getByLabelText('Nombre de la cuenta'), 'Otra');

    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(await screen.findByText(/No se pudo conectar/)).toBeTruthy();
  });
});
