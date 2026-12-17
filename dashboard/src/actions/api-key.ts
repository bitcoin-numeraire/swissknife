import { useMemo } from 'react';
import useSWR, { mutate } from 'swr';

import { listApiKeys } from 'src/lib/swissknife';

import { endpointKeys } from './keys';

// ----------------------------------------------------------------------

export function refreshApiKeys() {
  return Promise.all([
    mutate(endpointKeys.apiKeys.list),
    mutate(endpointKeys.account.apiKeys.list),
  ]);
}

export function useListApiKeys() {
  const fetcher = async () => {
    const { data, error } = await listApiKeys();
    if (error) {
      throw Error(error.reason);
    }

    return data;
  };

  const { data, error, isLoading, isValidating } = useSWR(endpointKeys.apiKeys.list, fetcher);

  return useMemo(
    () => ({
      apiKeys: data,
      apiKeysLoading: isLoading,
      apiKeysError: error,
      apiKeysValidating: isValidating,
    }),
    [data, error, isLoading, isValidating]
  );
}
