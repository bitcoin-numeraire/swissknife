import useSWR from 'swr';
import { useMemo } from 'react';

import { getWallet, Permission, listWallets, listWalletOverviews } from 'src/lib/swissknife';

import { useHasPermissions } from 'src/auth/hooks';

import { endpointKeys } from './keys';

// ----------------------------------------------------------------------

export function useGetWallet(id: string) {
  const canRead = useHasPermissions(Permission.READ_WALLET);
  const result = useSWR(canRead ? endpointKeys.wallets.get(id) : null, () =>
    getWallet<true>({ path: { id } })
  );

  return useMemo(
    () => ({
      wallet: result.data?.data,
      walletLoading: result.isLoading,
      walletError: result.error,
      walletValidating: result.isValidating,
    }),
    [result]
  );
}

export function useListWallets(enabled = true) {
  const canRead = useHasPermissions(Permission.READ_WALLET);
  const result = useSWR(enabled && canRead ? endpointKeys.wallets.list : null, () =>
    listWallets<true>({ throwOnError: true })
  );

  return useMemo(
    () => ({
      wallets: result.data?.data,
      walletsLoading: result.isLoading,
      walletsError: result.error,
      walletsValidating: result.isValidating,
    }),
    [result]
  );
}

export function useListWalletOverviews() {
  const canRead = useHasPermissions(Permission.READ_WALLET);
  const result = useSWR(canRead ? endpointKeys.wallets.listOverviews : null, () =>
    listWalletOverviews<true>()
  );

  return useMemo(
    () => ({
      walletOverviews: result.data?.data,
      walletOverviewsLoading: result.isLoading,
      walletOverviewsError: result.error,
      walletOverviewsValidating: result.isValidating,
    }),
    [result]
  );
}
