import * as SecureStore from 'expo-secure-store';
import { isSession, type Session } from './session';

/** Where the session lives between launches. */
export interface SessionStorage {
  load(): Promise<Session | null>;
  save(session: Session): Promise<void>;
  clear(): Promise<void>;
}

const KEY = 'qik.session';

/**
 * Keeps the session in the platform's secure storage (iOS Keychain / Android Keystore), never in
 * AsyncStorage or any plain-text store. Whatever is stored is validated on the way out: a corrupt
 * or foreign value is discarded instead of trusted.
 */
export class SecureSessionStorage implements SessionStorage {
  async load(): Promise<Session | null> {
    let raw: string | null;
    try {
      raw = await SecureStore.getItemAsync(KEY);
    } catch {
      return null; // an unreadable keystore means "not signed in", never a crash at launch
    }
    if (raw === null) {
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isSession(parsed)) {
        return parsed;
      }
    } catch {
      // fall through: corrupt JSON
    }
    await this.clear();
    return null;
  }

  async save(session: Session): Promise<void> {
    await SecureStore.setItemAsync(KEY, JSON.stringify(session));
  }

  async clear(): Promise<void> {
    try {
      await SecureStore.deleteItemAsync(KEY);
    } catch {
      // nothing else to do: the in-memory session is already gone
    }
  }
}
