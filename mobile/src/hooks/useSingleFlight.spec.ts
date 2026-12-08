import { act, renderHook } from '@testing-library/react-native';
import { deferred } from '../testing/fake-server';
import { useSingleFlight } from './useSingleFlight';

describe('useSingleFlight', () => {
  it('ignores a second run while the first is still in flight', async () => {
    const { result } = await renderHook(() => useSingleFlight());
    const gate = deferred<void>();
    const task = jest.fn(() => gate.promise);

    await act(async () => {
      // Both calls happen before React re-renders, like two quick taps.
      void result.current.run(task);
      void result.current.run(task);
    });
    expect(task).toHaveBeenCalledTimes(1);
    expect(result.current.pending).toBe(true);

    await act(async () => {
      gate.resolve();
      await gate.promise;
    });
    expect(result.current.pending).toBe(false);
  });

  it('can run again once the previous run has finished', async () => {
    const { result } = await renderHook(() => useSingleFlight());
    const task = jest.fn(() => Promise.resolve());

    await act(async () => {
      await result.current.run(task);
    });
    await act(async () => {
      await result.current.run(task);
    });
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('releases the guard when the task fails', async () => {
    const { result } = await renderHook(() => useSingleFlight());
    const failing = jest.fn(() => Promise.reject(new Error('boom')));
    const next = jest.fn(() => Promise.resolve());

    await act(async () => {
      await result.current.run(failing).catch(() => undefined);
    });
    expect(result.current.pending).toBe(false);

    await act(async () => {
      await result.current.run(next);
    });
    expect(next).toHaveBeenCalledTimes(1);
  });
});
