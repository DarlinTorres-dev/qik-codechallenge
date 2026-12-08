import { useCallback, useRef, useState } from 'react';

/**
 * Lets an action (a form submit) run once at a time. A second call made while the first is still
 * running is ignored. The guard is a ref, not state: a second tap can arrive before React has
 * re-rendered the disabled button, and state would still read "idle" at that moment.
 *
 * `run` never throws on its own: the task handles its own errors, and the guard is released
 * whatever happens.
 */
export function useSingleFlight() {
  const running = useRef(false);
  const [pending, setPending] = useState(false);

  const run = useCallback(async (task: () => Promise<void>): Promise<void> => {
    if (running.current) {
      return;
    }
    running.current = true;
    setPending(true);
    try {
      await task();
    } finally {
      running.current = false;
      setPending(false);
    }
  }, []);

  return { pending, run };
}
