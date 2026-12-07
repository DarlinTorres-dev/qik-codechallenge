import { useApolloClient } from '@apollo/client/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TRANSACTIONS_QUERY } from '../api/operations';
import type { Transaction, TransactionFilter } from '../domain/types';

export const PAGE_SIZE = 20;

export type TransactionsStatus = 'idle' | 'loading' | 'loadingMore' | 'error';

export interface UseTransactions {
  items: Transaction[];
  totalCount: number;
  hasNextPage: boolean;
  status: TransactionsStatus;
  /** Whether the failure was while loading MORE (the rows already shown stay valid). */
  failedLoadingMore: boolean;
  /** Reloads from the first page, keeping what is on screen until the new data arrives. */
  reload: () => void;
  loadMore: () => void;
}

interface ListState {
  /** Which account + filter these rows belong to. */
  key: string;
  items: Transaction[];
  totalCount: number;
  hasNextPage: boolean;
  nextPage: number;
  status: TransactionsStatus;
  failedLoadingMore: boolean;
}

const initialState = (key: string): ListState => ({
  key,
  items: [],
  totalCount: 0,
  hasNextPage: false,
  nextPage: 1,
  status: 'loading',
  failedLoadingMore: false,
});

/**
 * Newest-first entries of one account, page by page (offset pagination, as the API offers).
 * Always reads from the network: a ledger must never show a cached, possibly stale history.
 *
 * It loads by itself on mount. Rows are tagged with the account and filter they were loaded for:
 * when either changes, the old rows are simply no longer shown, and an answer that arrives for a
 * previous filter is ignored, so a slow request can never overwrite the rows of the current one.
 */
export function useTransactions(accountId: string, filter: TransactionFilter): UseTransactions {
  const client = useApolloClient();
  const key = JSON.stringify([accountId, filter.type, filter.from, filter.to]);
  const [state, setState] = useState<ListState>(() => initialState(key));
  const view = state.key === key ? state : initialState(key);
  const generation = useRef(0);

  const stableFilter = useMemo(
    () => ({ type: filter.type, from: filter.from, to: filter.to }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the filter's identity
    [key],
  );

  /** Fetches one page and stores it. Only touches state after the response, never synchronously. */
  const run = useCallback(
    async (page: number, mode: 'replace' | 'append') => {
      const mine = ++generation.current;
      try {
        const result = await client.query({
          query: TRANSACTIONS_QUERY,
          variables: { accountId, filter: stableFilter, page, pageSize: PAGE_SIZE },
          fetchPolicy: 'network-only',
        });
        const data = result.data?.transactions;
        if (!data) {
          throw new Error('empty response');
        }
        if (mine !== generation.current) {
          return; // a newer request superseded this one
        }
        setState((previous) => ({
          key,
          items: mode === 'append' ? [...previous.items, ...data.items] : data.items,
          totalCount: data.totalCount,
          hasNextPage: data.hasNextPage,
          nextPage: data.page + 1,
          status: 'idle',
          failedLoadingMore: false,
        }));
      } catch {
        if (mine !== generation.current) {
          return;
        }
        setState((previous) => ({
          ...(previous.key === key ? previous : initialState(key)),
          status: 'error',
          failedLoadingMore: mode === 'append',
        }));
      }
    },
    [client, accountId, stableFilter, key],
  );

  /** For user actions: shows the spinner right away, then loads. */
  const fetchPage = useCallback(
    (page: number, mode: 'replace' | 'append') => {
      setState((previous) => ({
        ...(previous.key === key ? previous : initialState(key)),
        status: mode === 'append' ? 'loadingMore' : 'loading',
        failedLoadingMore: false,
      }));
      void run(page, mode);
    },
    [key, run],
  );

  const reload = useCallback(() => {
    fetchPage(1, 'replace');
  }, [fetchPage]);

  const { status, hasNextPage, failedLoadingMore, nextPage } = view;
  const loadMore = useCallback(() => {
    const canContinue =
      (status === 'idle' && hasNextPage) || (status === 'error' && failedLoadingMore);
    if (canContinue) {
      fetchPage(nextPage, 'append');
    }
  }, [status, hasNextPage, failedLoadingMore, nextPage, fetchPage]);

  // The first page of a new account/filter is already shown as "loading" (see `view`), so this
  // initial load has nothing to announce.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetching: state is only set once the response arrives
    void run(1, 'replace');
  }, [run]);
  return {
    items: view.items,
    totalCount: view.totalCount,
    hasNextPage: view.hasNextPage,
    status: view.status,
    failedLoadingMore: view.failedLoadingMore,
    reload,
    loadMore,
  };
}
