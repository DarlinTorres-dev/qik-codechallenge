import { ApolloClient, ApolloLink, HttpLink, InMemoryCache } from '@apollo/client';
import { SetContextLink } from '@apollo/client/link/context';
import { ErrorLink } from '@apollo/client/link/error';
import { CombinedGraphQLErrors } from '@apollo/client/errors';
import type { ConnectivityStore } from '../connectivity/connectivity-store';
import {
  createConnectivityLink,
  createTimeoutLink,
  REQUEST_TIMEOUT_MS,
} from '../connectivity/links';

export interface ApolloClientOptions {
  url: string;
  /** The token of the signed-in user. The client is created per session. */
  accessToken: string;
  /** Called when the server says the token is no longer valid, so the app can sign out. */
  onUnauthenticated: () => void;
  fetchImpl?: typeof fetch;
  /** Told whether the API could be reached, from the outcome of each request. */
  connectivity?: ConnectivityStore;
  /** How long a request may take before the app gives up on it. */
  timeoutMs?: number;
}

/**
 * GraphQL client for ONE signed-in session. Its cache holds that user's data, so a new client is
 * built for every session and the old one is discarded on sign-out: nothing can leak from one
 * account to the next on a shared phone.
 */
export function createApolloClient(options: ApolloClientOptions): ApolloClient {
  const authLink = new SetContextLink((previous) => ({
    headers: { ...previous.headers, Authorization: `Bearer ${options.accessToken}` },
  }));

  const errorLink = new ErrorLink(({ error }) => {
    if (
      CombinedGraphQLErrors.is(error) &&
      error.errors.some((e) => e.extensions?.code === 'UNAUTHENTICATED')
    ) {
      options.onUnauthenticated();
    }
  });

  // Order matters: the connectivity link sits OUTSIDE the timeout link, so it sees a timeout as the
  // failure it is.
  const links: ApolloLink[] = [errorLink, authLink];
  if (options.connectivity) {
    links.push(createConnectivityLink(options.connectivity));
  }
  links.push(
    createTimeoutLink(options.timeoutMs ?? REQUEST_TIMEOUT_MS),
    new HttpLink({ uri: options.url, fetch: options.fetchImpl }),
  );

  return new ApolloClient({ cache: new InMemoryCache(), link: ApolloLink.from(links) });
}
