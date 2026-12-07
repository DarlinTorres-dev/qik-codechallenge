import * as SecureStore from 'expo-secure-store';
import type { Session } from './session';
import { SecureSessionStorage } from './session-storage';

const session: Session = {
  accessToken: 'jwt-token',
  expiresAt: 5_000_000,
  user: { id: 'u1', email: 'ana@example.com', fullName: 'Ana Pérez' },
};

describe('SecureSessionStorage', () => {
  const storage = new SecureSessionStorage();

  it('returns null when nothing is stored', async () => {
    await expect(storage.load()).resolves.toBeNull();
  });

  it('saves to and loads from the secure store', async () => {
    await storage.save(session);

    await expect(storage.load()).resolves.toEqual(session);
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('qik.session', expect.any(String));
  });

  it('clear removes it', async () => {
    await storage.save(session);

    await storage.clear();

    await expect(storage.load()).resolves.toBeNull();
  });

  it.each(['not json', '{"accessToken":"x"}', '[]', 'null', '"text"'])(
    'discards a corrupt or foreign value (%s) instead of trusting it',
    async (garbage) => {
      await SecureStore.setItemAsync('qik.session', garbage);

      await expect(storage.load()).resolves.toBeNull();
      await expect(SecureStore.getItemAsync('qik.session')).resolves.toBeNull(); // and removes it
    },
  );

  it('treats an unreadable keystore as "not signed in" instead of crashing at launch', async () => {
    jest.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error('keystore locked'));

    await expect(storage.load()).resolves.toBeNull();
  });

  it('clear never throws, even if the keystore fails', async () => {
    jest.mocked(SecureStore.deleteItemAsync).mockRejectedValueOnce(new Error('keystore locked'));

    await expect(storage.clear()).resolves.toBeUndefined();
  });
});
