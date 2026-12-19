import type { Account, Invoice, Payment } from 'src/lib/swissknife';

import { vi, it, expect, describe, beforeEach } from 'vitest';
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react';

import { ThemeProvider } from '@mui/material/styles';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';

import { Permission } from 'src/lib/swissknife';
import { createTheme } from 'src/theme/create-theme';
import { client } from 'src/lib/swissknife/client.gen';

import { AuthContext } from 'src/auth/context/auth-context';

import { ActivityView, AdminTransactionsView } from './activity-view';

const mocks = vi.hoisted(() => ({
  permissions: [] as string[],
  accounts: [] as Account[],
  invoices: [] as Invoice[],
  payments: [] as Payment[],
  accountError: undefined as Error | undefined,
  listAccounts: vi.fn(),
  mutate: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  replace: vi.fn(),
  handleActionError: vi.fn(),
  params: new URLSearchParams(),
}));

vi.mock('src/routes/hooks', () => ({
  useRouter: () => ({ push: vi.fn(), replace: mocks.replace }),
  useSearchParams: () => mocks.params,
}));
vi.mock('src/locales', () => ({
  useTranslate: () => ({
    t: (key: string, options?: { count?: number; wallet?: string }) =>
      options?.wallet ?? (options?.count === undefined ? key : `${key}:${options.count}`),
  }),
  formatNumberLocale: () => 'en-US',
}));
vi.mock('src/components/settings', () => ({
  useSettingsContext: () => ({ state: { currency: 'USD', displayUnit: 'sats' } }),
}));
vi.mock('src/components/chart', () => ({ Chart: () => null, useChart: () => ({}) }));
vi.mock('src/sections/wallet/money-drawers', () => ({
  SendMoneyDrawer: () => null,
  ReceiveMoneyDrawer: () => null,
}));
vi.mock('src/actions/account', () => ({
  useListAccounts: (enabled: boolean) => {
    mocks.listAccounts(enabled);
    return { accounts: enabled ? mocks.accounts : undefined, accountsError: mocks.accountError };
  },
}));
vi.mock('src/actions/invoices', () => ({
  useListInvoices: () => ({ invoices: mocks.invoices, invoicesLoading: false }),
}));
vi.mock('src/actions/payments', () => ({
  useListPayments: () => ({ payments: mocks.payments, paymentsLoading: false }),
}));
vi.mock('src/actions/account-wallet', () => ({
  useActiveWallet: () => ({
    wallet: {
      id: 'personal-wallet',
      balance: { available_msat: 0 },
      invoices: mocks.invoices,
      payments: mocks.payments,
    },
  }),
}));
vi.mock('src/actions/mempool-space', () => ({
  useFetchFiatPrices: () => ({ fiatPrices: { USD: 0, CHF: 0, EUR: 0 } }),
}));
vi.mock('swr', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  mutate: mocks.mutate,
}));
vi.mock('src/components/snackbar', () => ({
  toast: { success: mocks.success, info: vi.fn(), error: mocks.error, warning: mocks.warning },
}));
vi.mock('src/utils/errors', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  handleActionError: mocks.handleActionError,
}));

const fetcher = vi.fn<typeof fetch>();
const common = {
  created_at: new Date('2026-10-28T12:00:00Z'),
  ledger: 'Lightning',
  amount_msat: 1000,
};
const invoice = {
  ...common,
  id: 'shared-id',
  wallet_id: 'wallet-treasury',
  description: 'Selected invoice',
  status: 'Expired',
} as Invoice;
const payment = {
  ...common,
  id: 'shared-id',
  wallet_id: 'wallet-shop',
  description: 'Selected payment',
  status: 'Failed',
} as Payment;

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
function requests() {
  return fetcher.mock.calls.map(([input]) => {
    const request = input as Request;
    const url = new URL(request.url);
    expect(url.origin).toBe('https://transactions.test');
    return {
      method: request.method,
      path: url.pathname,
      query: {
        ...Object.fromEntries(url.searchParams),
        ids: url.searchParams.getAll('ids').join(','),
      },
    };
  });
}
function viewWithProviders(wallet = false) {
  return (
    <ThemeProvider theme={createTheme()}>
      <LocalizationProvider dateAdapter={AdapterDayjs}>
        <AuthContext.Provider
          value={{
            user: { permissions: mocks.permissions },
            loading: false,
            authenticated: true,
            unauthenticated: false,
          }}
        >
          {wallet ? <ActivityView /> : <AdminTransactionsView />}
        </AuthContext.Provider>
      </LocalizationProvider>
    </ThemeProvider>
  );
}
function renderView(wallet = false) {
  return render(viewWithProviders(wallet));
}
function selectRow(description: string) {
  fireEvent.click(
    within(screen.getByRole('row', { name: new RegExp(description) })).getByRole('checkbox')
  );
}
async function confirmDelete() {
  fireEvent.click(screen.getByRole('button', { name: /activity_view.delete_selected/ }));
  const dialog = screen.getByRole('dialog');
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: /^delete \(/ }));
  await screen.findByRole('table');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
}

beforeEach(() => {
  vi.clearAllMocks();
  fetcher.mockReset();
  fetcher.mockImplementation(async (request) =>
    response(new URL((request as Request).url).searchParams.getAll('ids').length)
  );
  client.setConfig({ baseUrl: 'https://transactions.test', fetch: fetcher, throwOnError: false });
  mocks.permissions = [
    Permission.READ_TRANSACTION,
    Permission.WRITE_TRANSACTION,
    Permission.READ_ACCOUNT,
    Permission.READ_WALLET,
  ];
  mocks.invoices = [
    invoice,
    { ...invoice, id: 'other-invoice', description: 'Unselected invoice' },
  ];
  mocks.payments = [
    payment,
    { ...payment, id: 'other-payment', description: 'Unselected payment' },
  ];
  mocks.accounts = [
    {
      id: 'account-treasury',
      display_name: 'Treasury',
      wallets: [
        {
          id: 'wallet-treasury',
          label: 'Cold reserve',
          asset: { name: 'Bitcoin', display_ticker: 'BTC', network: 'Bitcoin' },
        },
      ],
    },
    {
      id: 'account-shop',
      identity: { subject: 'auth0|shop-owner' },
      wallets: [
        {
          id: 'wallet-shop',
          label: 'Checkout',
          asset: { display_ticker: 'BTC', network: 'Bitcoin' },
        },
      ],
    },
  ] as Account[];
  mocks.accountError = undefined;
  mocks.params = new URLSearchParams();
});

describe('administrative transactions', () => {
  it('shows linked account and wallet labels and keeps owner links separate from the transaction drawer', () => {
    renderView();
    const row = within(screen.getByRole('row', { name: /Selected invoice/ }));
    expect(row.getByRole('link', { name: 'Treasury' })).toHaveAttribute(
      'href',
      '/admin/accounts?id=account-treasury'
    );
    expect(row.getByRole('link', { name: 'Cold reserve' })).toHaveAttribute(
      'href',
      '/admin/wallets?id=wallet-treasury'
    );
    expect(row.queryByText(/Mainnet/)).not.toBeInTheDocument();
    expect(row.getByText(/transaction_details.expired/i)).toBeVisible();
    const account = row.getByRole('link', { name: 'Treasury' });
    account.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(account);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'auth0|shop-owner' })).toHaveLength(2);
  });

  it('identifies an unnamed wallet in the table and cleanup confirmation', () => {
    mocks.accounts[0].wallets[0].label = null;
    mocks.params.set('wallet_id', invoice.wallet_id);
    renderView();
    expect(screen.getAllByRole('link', { name: 'BTC · Mainnet' })).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'activity_view.clean' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('Treasury')).toBeVisible();
    expect(dialog.getByText('BTC · Mainnet · wallet-treasury')).toBeVisible();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('shows the owner and network in the drawer and warns about settled history', async () => {
    mocks.payments = [{ ...payment, status: 'Settled', payment_time: new Date() }];
    renderView();
    fireEvent.click(screen.getByText('Selected payment'));
    const drawer = within(screen.getByRole('dialog'));
    expect(drawer.getByText('Checkout')).toBeVisible();
    expect(drawer.getByText(/transaction_details.settled/i)).toBeVisible();
    expect(drawer.getByText('BTC · Mainnet')).toBeVisible();
    expect(drawer.getByText('account-shop')).toBeVisible();
    expect(drawer.getByText('wallet-shop')).toBeVisible();
    fireEvent.click(drawer.getByRole('button', { name: 'delete' }));
    expect(screen.getByText('activity_view.settled_warning:1')).toBeVisible();
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^delete \(/ }));
    await waitFor(() =>
      expect(requests()).toEqual([
        {
          method: 'DELETE',
          path: '/v1/payments',
          query: { ids: 'shared-id', status: 'Settled', wallet_id: 'wallet-shop' },
        },
      ])
    );
    await screen.findByRole('table');
  });

  it('preserves a wallet link when closing a deep-linked drawer', () => {
    mocks.params.set('wallet_id', 'wallet-treasury');
    mocks.params.set('type', 'invoice');
    mocks.params.set('id', invoice.id);
    renderView();
    const drawer = within(screen.getByRole('dialog'));
    expect(drawer.getByText('Selected invoice')).toBeVisible();
    fireEvent.click(drawer.getByRole('button', { name: 'close' }));
    expect(mocks.replace).toHaveBeenCalledWith(
      '/admin/transactions?type=invoice&wallet_id=wallet-treasury'
    );
  });

  it('keeps pending payments selectable and excludes them and adjustments from deletion', async () => {
    mocks.payments = [{ ...payment, status: 'Pending' }];
    mocks.invoices.push({
      ...invoice,
      id: 'credit',
      // Simulate a server returning a ledger outside the generated client schema.
      ledger: 'Adjustment' as Invoice['ledger'],
      status: 'Settled',
      payment_time: new Date(),
      description: 'Opening credit',
    });
    renderView();
    selectRow('Selected payment');
    expect(screen.getByText('activity_view.skipped_pending:1')).toBeVisible();
    selectRow('Opening credit');
    expect(screen.getByRole('button', { name: /activity_view.delete_selected/ })).toBeDisabled();
    selectRow('Selected invoice');
    expect(screen.getByText('activity_view.skipped:2')).toBeVisible();
    await confirmDelete();
    expect(requests()).toEqual([
      { method: 'DELETE', path: '/v1/invoices', query: { ids: 'shared-id', status: 'Expired' } },
    ]);
    expect(screen.getByText('activity_view.selected:2')).toBeVisible();
    for (const name of [/Selected payment/, /Opening credit/]) {
      expect(within(screen.getByRole('row', { name })).getByRole('checkbox')).toBeChecked();
    }
  });

  it('limits directory links to exact wallets including totals, select all and cleanup', async () => {
    mocks.params.set('wallet_id', 'wallet-treasury');
    mocks.payments = [{ ...payment, description: 'Transfer from wallet-treasury' }];
    renderView();
    expect(screen.queryByText('Transfer from wallet-treasury')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /activity_view.all/ })).toHaveTextContent('2');
    expect(screen.getByPlaceholderText('activity_view.search')).toHaveValue('');
    fireEvent.click(screen.getByRole('checkbox', { name: /activity_view.select_all/ }));
    expect(screen.getByText('activity_view.selected:2')).toBeVisible();
    expect(screen.getByRole('button', { name: 'activity_view.clean' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'activity_view.clear' }));
    fireEvent.change(screen.getByPlaceholderText('activity_view.search'), {
      target: { value: 'Unselected' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'activity_view.clean' }));
    expect(screen.getByText(/activity_view.filtered_scope/)).toBeVisible();
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^delete \(/ }));
    await waitFor(() =>
      expect(requests()).toEqual([
        {
          method: 'DELETE',
          path: '/v1/invoices',
          query: { ids: 'other-invoice', status: 'Expired', wallet_id: 'wallet-treasury' },
        },
      ])
    );
  });

  it('confirms cleanup across wallets, preserves the snapshot and reports a changed count', async () => {
    fetcher.mockResolvedValueOnce(response(2)).mockResolvedValueOnce(response(1));
    const view = renderView();
    fireEvent.click(screen.getByRole('button', { name: 'activity_view.clean' }));
    expect(screen.getByText('activity_view.all_wallets')).toBeVisible();
    expect(fetcher).not.toHaveBeenCalled();
    mocks.payments = [...mocks.payments, { ...payment, id: 'later' }];
    view.rerender(viewWithProviders());
    fireEvent.click(screen.getByRole('button', { name: /^delete \(/ }));
    await waitFor(() => expect(mocks.warning).toHaveBeenCalledWith('activity_view.changed:3'));
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.mutate).toHaveBeenCalledTimes(2);
    expect(requests()).toEqual([
      {
        method: 'DELETE',
        path: '/v1/invoices',
        query: { ids: 'shared-id,other-invoice', status: 'Expired' },
      },
      {
        method: 'DELETE',
        path: '/v1/payments',
        query: { ids: 'shared-id,other-payment', status: 'Failed' },
      },
    ]);
  });

  it('keeps the admin chart collapsed and respects transaction kind when cleaning', async () => {
    mocks.params.set('type', 'payment');
    renderView();
    const toggle = screen.getByRole('button', { name: 'activity_view.flow_title' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'activity_view.clean' }));
    fireEvent.click(screen.getByRole('button', { name: 'cancel' }));
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'activity_view.clean' }));
    fireEvent.click(screen.getByRole('button', { name: /^delete \(/ }));
    await waitFor(() =>
      expect(requests()).toEqual([
        {
          method: 'DELETE',
          path: '/v1/payments',
          query: { ids: 'shared-id,other-payment', status: 'Failed' },
        },
      ])
    );
  });

  it('deletes exactly the selected mixed resource IDs after confirmation', async () => {
    renderView();
    selectRow('Selected invoice');
    selectRow('Selected payment');
    expect(screen.getByText('activity_view.selected:2')).toBeVisible();
    await confirmDelete();
    expect(requests()).toEqual([
      { method: 'DELETE', path: '/v1/invoices', query: { status: 'Expired', ids: 'shared-id' } },
      { method: 'DELETE', path: '/v1/payments', query: { status: 'Failed', ids: 'shared-id' } },
    ]);
    expect(mocks.success).toHaveBeenCalledWith('activity_view.deleted:2');
    expect(mocks.mutate).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('activity_view.selected:2')).not.toBeInTheDocument();
  });

  it('searches ownership and removes hidden rows from the selection before select-all deletion', async () => {
    renderView();
    selectRow('Selected payment');
    fireEvent.change(screen.getByPlaceholderText('activity_view.search'), {
      target: { value: 'Cold reserve' },
    });
    expect(screen.queryByRole('row', { name: /Selected payment/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /activity_view.delete_selected/ })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /activity_view.select_all/ }));
    await confirmDelete();
    expect(requests()).toEqual([
      {
        method: 'DELETE',
        path: '/v1/invoices',
        query: { status: 'Expired', ids: 'shared-id,other-invoice' },
      },
    ]);
  });

  it('selects filtered transactions across pages and adjusts the page after refresh', async () => {
    mocks.invoices = Array.from({ length: 103 }, (_, i) => ({
      ...invoice,
      id: `invoice-${i}`,
      description: `Batch invoice ${i}`,
    }));
    mocks.payments = [];
    const view = renderView();
    fireEvent.click(screen.getByRole('button', { name: 'Go to next page' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /activity_view.select_all/ }));
    expect(screen.getByText('activity_view.selected:103')).toBeVisible();
    await confirmDelete();
    const batches = requests().map(({ query }) => query.ids.split(','));
    expect(batches.map((batch) => batch.length)).toEqual([100, 3]);
    expect(new Set(batches.flat())).toEqual(new Set(mocks.invoices.map((row) => row.id)));
    mocks.invoices = [invoice];
    view.rerender(viewWithProviders());
    expect(screen.getByRole('row', { name: /Selected invoice/ })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Go to previous page' })).toBeDisabled();
  });

  it('cancels confirmation without deleting or clearing the selection', async () => {
    renderView();
    selectRow('Selected invoice');
    fireEvent.click(screen.getByRole('button', { name: /activity_view.delete_selected/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(fetcher).not.toHaveBeenCalled();
    expect(screen.getByText('activity_view.selected:1')).toBeVisible();
  });

  it('keeps failed payments selected and refreshes invoices when only the invoice request succeeds', async () => {
    const error = { reason: 'Payment service unavailable.' };
    fetcher.mockResolvedValueOnce(response(1)).mockResolvedValueOnce(response(error, 422));
    renderView();
    selectRow('Selected invoice');
    selectRow('Selected payment');
    await confirmDelete();
    expect(mocks.error).toHaveBeenCalledWith('activity_view.partial:1', {
      description: error.reason,
    });
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.mutate).toHaveBeenCalledTimes(2);
    expect(
      within(screen.getByRole('row', { name: /Selected payment/ })).getByRole('checkbox')
    ).toBeChecked();
    expect(
      within(screen.getByRole('row', { name: /Selected invoice/ })).getByRole('checkbox')
    ).not.toBeChecked();
  });

  it('does not report success or clear selection when the API rejects deletion', async () => {
    fetcher.mockImplementation(async () => response({ reason: 'Forbidden' }, 403));
    renderView();
    selectRow('Selected payment');
    await confirmDelete();
    expect(requests()).toEqual([
      { method: 'DELETE', path: '/v1/payments', query: { status: 'Failed', ids: 'shared-id' } },
    ]);
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.mutate).not.toHaveBeenCalled();
    expect(screen.getByText('activity_view.selected:1')).toBeVisible();
  });

  it('denies write-only access before fetching ownership metadata', () => {
    mocks.permissions = [Permission.WRITE_TRANSACTION, Permission.READ_ACCOUNT];
    renderView();
    expect(screen.getByText('Permission denied')).toBeInTheDocument();
    expect(mocks.listAccounts).toHaveBeenCalledWith(false);
  });

  it('does not offer deletion or request accounts without the corresponding permissions', () => {
    mocks.permissions = [Permission.READ_TRANSACTION];
    renderView();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /activity_view.delete_selected/ })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'activity_view.clean' })).not.toBeInTheDocument();
    expect(mocks.listAccounts).toHaveBeenCalledWith(false);
    expect(screen.queryByRole('link', { name: 'wallet-treasury' })).not.toBeInTheDocument();
    expect(screen.getAllByText('wallet-treasury')).toHaveLength(2);
    fireEvent.click(screen.getByText('Selected invoice'));
    const drawer = within(screen.getByRole('dialog'));
    expect(drawer.getByText('wallet-treasury')).toBeVisible();
    expect(drawer.queryByText('Treasury')).not.toBeInTheDocument();
    expect(drawer.queryByText('account-treasury')).not.toBeInTheDocument();
    expect(drawer.queryByRole('button', { name: 'delete' })).not.toBeInTheDocument();
  });

  it('keeps transactions accessible if ownership metadata cannot be loaded', () => {
    mocks.accounts = [];
    mocks.accountError = new Error('Unavailable');
    renderView();
    expect(screen.getByRole('alert')).toHaveTextContent('activity_view.ownership_unavailable');
    expect(screen.getByRole('row', { name: /Selected invoice/ })).toBeVisible();
    expect(screen.getAllByRole('link', { name: 'wallet-treasury' })).toHaveLength(2);
  });

  it('does not expose administrative ownership or bulk deletion on the wallet activity screen', () => {
    renderView(true);
    expect(
      screen.queryByRole('button', { name: /activity_view.delete_selected/ })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Treasury' })).not.toBeInTheDocument();
    expect(mocks.listAccounts).not.toHaveBeenCalled();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
