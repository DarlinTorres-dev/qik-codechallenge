/**
 * Secure storage is native: in tests it is replaced by an in-memory store with the same API, so
 * the storage code runs for real and tests can inspect exactly what would be written to the Keychain.
 */
const mockMemory = new Map<string, string>();

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn((key: string) => Promise.resolve(mockMemory.get(key) ?? null)),
  setItemAsync: jest.fn((key: string, value: string) => {
    mockMemory.set(key, value);
    return Promise.resolve();
  }),
  deleteItemAsync: jest.fn((key: string) => {
    mockMemory.delete(key);
    return Promise.resolve();
  }),
}));

/** Screens read the device's safe-area insets; in tests there is no device, so they are all zero. */
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default,
);

beforeEach(() => {
  mockMemory.clear();
});

export {};
