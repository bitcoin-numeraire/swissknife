import useSWR from 'swr';
import { useMemo } from 'react';

import { Permission, getAddress, listAddresses } from 'src/lib/swissknife';

import { useHasPermissions } from 'src/auth/hooks';

import { endpointKeys } from './keys';

export function useListLnAddresses(limit?: number, offset?: number) {
  const canRead = useHasPermissions(Permission.READ_LN_ADDRESS);
  const fetcher = async () => {
    const { data, error } = await listAddresses({ query: { limit, offset } });
    if (error) {
      throw Error(error.reason);
    }

    return data;
  };

  const { data, error, isLoading, isValidating } = useSWR(
    canRead ? endpointKeys.lightning.addresses.list : null,
    fetcher
  );

  return useMemo(
    () => ({
      lnAddresses: data,
      lnAddressesLoading: isLoading,
      lnAddressesError: error,
      lnAddressesValidating: isValidating,
    }),
    [data, error, isLoading, isValidating]
  );
}

export function useGetLnAddress(id: string) {
  const canRead = useHasPermissions(Permission.READ_LN_ADDRESS);
  const fetcher = async () => {
    const { data, error } = await getAddress({ path: { id } });
    if (error) {
      throw Error(error.reason);
    }

    return data;
  };

  const { data, error, isLoading, isValidating } = useSWR(
    canRead ? endpointKeys.lightning.addresses.get : null,
    fetcher
  );

  return {
    lnAddress: data,
    lnAddressLoading: isLoading,
    lnAddressError: error,
    lnAddressValidating: isValidating,
  };
}
