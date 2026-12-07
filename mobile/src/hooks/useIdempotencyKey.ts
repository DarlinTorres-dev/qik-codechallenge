import { randomUUID } from 'expo-crypto';
import { useCallback, useRef } from 'react';

/**
 * One idempotency key per DISTINCT operation. While the user retries the very same operation
 * (after a timeout, a dropped connection, a "busy" answer...) the key stays the same, so the
 * server applies it at most once even if the first attempt did reach it. Changing anything about
 * the operation, or finishing it, starts a new key.
 */
export function useIdempotencyKey() {
  const current = useRef<{ fingerprint: string; key: string } | null>(null);

  const keyFor = useCallback((fingerprint: string): string => {
    if (current.current?.fingerprint !== fingerprint) {
      current.current = { fingerprint, key: randomUUID() };
    }
    return current.current.key;
  }, []);

  const reset = useCallback(() => {
    current.current = null;
  }, []);

  return { keyFor, reset };
}
