import useSWR from 'swr';
import { useMemo } from 'react';

import {
  Permission,
  getInvoice,
  listInvoices,
  InvoiceOrderBy,
  OrderDirection,
} from 'src/lib/swissknife';

import { useHasPermissions } from 'src/auth/hooks';

import { endpointKeys } from './keys';

// ----------------------------------------------------------------------

export function useListInvoices(limit?: number, offset?: number) {
  const canRead = useHasPermissions(Permission.READ_TRANSACTION);
  const fetcher = async () => {
    const { data, error } = await listInvoices({
      query: {
        limit,
        offset,
        order_by: InvoiceOrderBy.CREATED_AT,
        order_direction: OrderDirection.DESC,
      },
    });
    if (error) {
      throw Error(error.reason);
    }

    return data;
  };

  const { data, error, isLoading, isValidating } = useSWR(
    canRead ? endpointKeys.invoices.list : null,
    fetcher
  );

  return useMemo(
    () => ({
      invoices: data,
      invoicesLoading: isLoading,
      invoicesError: error,
      invoicesValidating: isValidating,
    }),
    [data, error, isLoading, isValidating]
  );
}

export function useGetInvoice(id: string) {
  const canRead = useHasPermissions(Permission.READ_TRANSACTION);
  const fetcher = async () => {
    const { data, error } = await getInvoice({ path: { id } });
    if (error) {
      throw Error(error.reason);
    }

    return data;
  };

  const { data, error, isLoading, isValidating } = useSWR(
    canRead ? endpointKeys.invoices.get : null,
    fetcher
  );

  return {
    invoice: data,
    invoiceLoading: isLoading,
    invoiceError: error,
    invoiceValidating: isValidating,
  };
}
