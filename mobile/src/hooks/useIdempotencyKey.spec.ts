import { renderHook } from '@testing-library/react-native';
import { useIdempotencyKey } from './useIdempotencyKey';

let mockCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => `00000000-0000-4000-8000-${String(++mockCounter).padStart(12, '0')}`),
}));

describe('useIdempotencyKey', () => {
  it('returns the same key while the operation is the same (a retry can never apply twice)', async () => {
    const { result } = await renderHook(() => useIdempotencyKey());

    const first = result.current.keyFor('acc|CREDIT|10.00|');
    const retry = result.current.keyFor('acc|CREDIT|10.00|');

    expect(retry).toBe(first);
  });

  it('returns a new key as soon as anything about the operation changes', async () => {
    const { result } = await renderHook(() => useIdempotencyKey());

    const first = result.current.keyFor('acc|CREDIT|10.00|');
    const edited = result.current.keyFor('acc|CREDIT|10.50|');

    expect(edited).not.toBe(first);
  });

  it('a key from before an edit is not reused if the user goes back to the old values', async () => {
    const { result } = await renderHook(() => useIdempotencyKey());

    const original = result.current.keyFor('acc|DEBIT|5|');
    result.current.keyFor('acc|DEBIT|6|');
    const back = result.current.keyFor('acc|DEBIT|5|');

    expect(back).not.toBe(original);
  });

  it('starts a new key after reset (the operation was completed)', async () => {
    const { result } = await renderHook(() => useIdempotencyKey());

    const first = result.current.keyFor('acc|CREDIT|10.00|');
    result.current.reset();

    expect(result.current.keyFor('acc|CREDIT|10.00|')).not.toBe(first);
  });

  it('produces keys the backend accepts (8-64 chars of A-Z a-z 0-9 . _ : -)', async () => {
    const { result } = await renderHook(() => useIdempotencyKey());

    expect(result.current.keyFor('x')).toMatch(/^[A-Za-z0-9._:-]{8,64}$/);
  });
});
