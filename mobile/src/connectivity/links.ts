import { ApolloLink } from '@apollo/client';
import { Observable, type Subscription } from 'rxjs';
import { classifyError } from '../api/errors';
import type { ConnectivityStore } from './connectivity-store';

/** How long a request may take before the app stops waiting for it. */
export const REQUEST_TIMEOUT_MS = 15_000;

/** The request got no answer in time. It is a failure to communicate: classified as NETWORK. */
export class RequestTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`The request got no answer in ${timeoutMs} ms`);
    this.name = 'RequestTimeoutError';
  }
}

/**
 * Gives every operation a deadline. When it passes, the request is cancelled (unsubscribing from
 * the HTTP link aborts the fetch) and the operation fails ONCE with `RequestTimeoutError`.
 *
 * Guarantees:
 *  - exactly one outcome: a result, an error or the timeout, never two; whatever the cancelled
 *    request would have said afterwards is dropped, so a late answer cannot overwrite anything;
 *  - nothing is re-sent: this link only waits and cancels, it never retries;
 *  - the timer is always cleared, however the operation ends or is cancelled.
 *
 * Note for writes: a timeout means the answer was not received, NOT that the server did nothing. The
 * server may still apply the operation; that is what idempotency keys are for.
 */
export function createTimeoutLink(timeoutMs: number): ApolloLink {
  return new ApolloLink(
    (operation, forward) =>
      new Observable((subscriber) => {
        let settled = false;
        let inner: Subscription | undefined;
        const finish = () => {
          settled = true;
          clearTimeout(timer);
        };
        const timer = setTimeout(() => {
          if (settled) {
            return;
          }
          finish();
          inner?.unsubscribe(); // aborts the request in flight
          subscriber.error(new RequestTimeoutError(timeoutMs));
        }, timeoutMs);

        inner = forward(operation).subscribe({
          next: (result) => {
            if (!settled) {
              subscriber.next(result);
            }
          },
          error: (error: unknown) => {
            if (!settled) {
              finish();
              subscriber.error(error);
            }
          },
          complete: () => {
            if (!settled) {
              finish();
              subscriber.complete();
            }
          },
        });

        return () => {
          finish(); // cancelled by the caller (a screen was left): no timeout may fire afterwards
          inner?.unsubscribe();
        };
      }),
  );
}

/**
 * Reports to the store whether the API could be reached, from what really happened to each request.
 *  - any answer from the server, whatever it says (data, GraphQL errors, a 4xx or 5xx): online;
 *  - a failure to communicate (no connection, unreachable host, timeout): offline.
 * A request cancelled on purpose says nothing about the connection, so it reports nothing.
 */
export function createConnectivityLink(store: ConnectivityStore): ApolloLink {
  return new ApolloLink(
    (operation, forward) =>
      new Observable((subscriber) => {
        const inner = forward(operation).subscribe({
          next: (result) => {
            store.report('online');
            subscriber.next(result);
          },
          error: (error: unknown) => {
            store.report(classifyError(error) === 'NETWORK' ? 'offline' : 'online');
            subscriber.error(error);
          },
          complete: () => subscriber.complete(),
        });
        return () => inner.unsubscribe();
      }),
  );
}
