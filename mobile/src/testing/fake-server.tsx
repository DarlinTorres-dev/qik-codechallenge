import { ApolloClient, ApolloLink, InMemoryCache } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Observable } from 'rxjs';
import { createConnectivityLink } from '../connectivity/links';
import type { ConnectivityStore } from '../connectivity/connectivity-store';

type Variables = Record<string, unknown>;
type Reply = { data?: unknown; errors?: { message: string; extensions?: { code: string } }[] };
export type Handler = (variables: Variables) => Reply | Promise<Reply>;

export interface FakeServer {
  client: ApolloClient;
  /** Every operation received, in order. */
  calls: { name: string; variables: Variables }[];
  callsOf: (name: string) => Variables[];
}

/**
 * A stand-in for the GraphQL API: each operation name is answered by a handler. A handler may
 * return a reply, a promise (to control timing), or throw (a network failure). Every call is
 * recorded, so tests can assert exactly what the app asked for.
 *
 * With a `connectivity` store, the app's own connectivity link sits in front of the fake server, so
 * a failure here is recorded exactly as a failure of the real network would be.
 */
export function createFakeServer(
  handlers: Record<string, Handler>,
  options: { connectivity?: ConnectivityStore } = {},
): FakeServer {
  const calls: FakeServer['calls'] = [];
  const link = new ApolloLink(
    (operation) =>
      new Observable((subscriber) => {
        const name = operation.operationName ?? 'anonymous';
        calls.push({ name, variables: operation.variables });
        const handler = handlers[name];
        if (!handler) {
          subscriber.error(new Error(`No handler for ${name}`));
          return;
        }
        Promise.resolve()
          .then(() => handler(operation.variables))
          .then(
            (reply) => {
              subscriber.next(reply as ApolloLink.Result);
              subscriber.complete();
            },
            (error: unknown) => subscriber.error(error),
          );
      }),
  );
  const client = new ApolloClient({
    cache: new InMemoryCache(),
    link: options.connectivity ? createConnectivityLink(options.connectivity).concat(link) : link,
  });
  return {
    client,
    calls,
    callsOf: (name) => calls.filter((call) => call.name === name).map((call) => call.variables),
  };
}

export function renderWithServer(ui: ReactElement, server: FakeServer) {
  return render(<ApolloProvider client={server.client}>{ui}</ApolloProvider>);
}

export function graphQlFailure(
  code: string,
  message = 'server detail that must not be shown',
): Reply {
  return { data: null, errors: [{ message, extensions: { code } }] };
}

/** A promise that is resolved from the outside, to decide when a response "arrives". */
export function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
