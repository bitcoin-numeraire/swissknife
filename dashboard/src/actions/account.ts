import useSWR from 'swr';
import { useMemo } from 'react';

import { Permission, listAccounts, getAccountById } from 'src/lib/swissknife';

import { useHasPermissions } from 'src/auth/hooks';

import { endpointKeys } from './keys';

// ----------------------------------------------------------------------

export function useListAccounts(enabled = true) {
  const canRead = useHasPermissions(Permission.READ_ACCOUNT);
  const result = useSWR(enabled && canRead ? endpointKeys.accounts.list : null, () =>
    listAccounts<true>({ throwOnError: true })
  );

  return useMemo(
    () => ({
      accounts: result.data?.data,
      accountsLoading: result.isLoading,
      accountsError: result.error,
      accountsValidating: result.isValidating,
    }),
    [result]
  );
}

export function useGetAccount(id: string) {
  const canRead = useHasPermissions(Permission.READ_ACCOUNT);
  const result = useSWR(canRead ? endpointKeys.accounts.get(id) : null, () =>
    getAccountById<true>({ path: { id } })
  );

  return useMemo(
    () => ({
      account: result.data?.data,
      accountLoading: result.isLoading,
      accountError: result.error,
      accountValidating: result.isValidating,
    }),
    [result]
  );
}
