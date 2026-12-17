import useSWR from 'swr';
import { useMemo } from 'react';

import { Permission, getPayment, listPayments, OrderDirection } from 'src/lib/swissknife';

import { useHasPermissions } from 'src/auth/hooks';

import { endpointKeys } from './keys';

// ----------------------------------------------------------------------

export function useListPayments(limit?: number, offset?: number) {
  const canRead = useHasPermissions(Permission.READ_TRANSACTION);
  const fetcher = async () => {
    const { data, error } = await listPayments({
      query: { limit, offset, order_direction: OrderDirection.DESC },
    });
    if (error) {
      throw Error(error.reason);
    }

    return data;
  };

  const { data, error, isLoading, isValidating } = useSWR(
    canRead ? endpointKeys.payments.list : null,
    fetcher
  );

  return useMemo(
    () => ({
      payments: data,
      paymentsLoading: isLoading,
      paymentsError: error,
      paymentsValidating: isValidating,
    }),
    [data, error, isLoading, isValidating]
  );
}

export function useGetPayment(id: string) {
  const canRead = useHasPermissions(Permission.READ_TRANSACTION);
  const fetcher = async () => {
    const { data, error } = await getPayment({ path: { id } });
    if (error) {
      throw Error(error.reason);
    }

    return data;
  };

  const { data, error, isLoading, isValidating } = useSWR(
    canRead ? endpointKeys.payments.get : null,
    fetcher
  );

  return {
    payment: data,
    paymentLoading: isLoading,
    paymentError: error,
    paymentValidating: isValidating,
  };
}
