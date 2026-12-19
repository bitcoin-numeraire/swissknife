'use client';

import type { TFunction } from 'i18next';
import type { ActivityRow, ITransaction } from 'src/types/transaction';

import { useState } from 'react';

import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';

import { compactId } from 'src/utils/format-string';
import { isErrorResponse, handleActionError } from 'src/utils/errors';

import { useTranslate } from 'src/locales';
import { Ledger, deleteInvoices, deletePayments } from 'src/lib/swissknife';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { ConfirmDialog } from 'src/components/custom-dialog';

import { TransactionType } from 'src/types/transaction';

export type Deletion = {
  mode: 'clean' | 'selected' | 'single';
  rows: ActivityRow[];
  walletId?: string;
  filtered?: boolean;
};

// Only ordinary payment rails support deletion. Operator adjustments are permanent.
const deletableRails = new Set<string>([Ledger.LIGHTNING, Ledger.INTERNAL, Ledger.ONCHAIN]);
const groups = [
  { type: TransactionType.INVOICE, status: 'Expired' },
  { type: TransactionType.PAYMENT, status: 'Failed' },
  { type: TransactionType.INVOICE, status: 'Pending' },
  { type: TransactionType.INVOICE, status: 'Settled' },
  { type: TransactionType.PAYMENT, status: 'Settled' },
] as const;

export function canDeleteTransaction(row: ITransaction) {
  return (
    deletableRails.has(row.ledger) &&
    groups.some((group) => row.transaction_type === group.type && row.status === group.status)
  );
}

export function canCleanTransaction(row: ITransaction) {
  return canDeleteTransaction(row) && (row.status === 'Failed' || row.status === 'Expired');
}

export function deletionExclusions(rows: ITransaction[], t: TFunction) {
  const skipped = rows.filter((row) => !canDeleteTransaction(row));
  if (!skipped.length) return null;
  const pendingOnly = skipped.every(
    (row) => row.transaction_type === TransactionType.PAYMENT && row.status === 'Pending'
  );
  return t(pendingOnly ? 'activity_view.skipped_pending' : 'activity_view.skipped', {
    count: skipped.length,
  });
}

// The API accepts repeated IDs in the URL. Bound request size on large selections.
const pageSize = 100;

async function deleteRows(
  rows: ActivityRow[],
  walletId: string | undefined,
  completed: ActivityRow[]
) {
  let deleted = 0;
  // Include the reviewed status in each DELETE. A payment or invoice that settled
  // since confirmation must survive cleanup, even if its ID still matches.
  for (const group of groups) {
    const matching = rows.filter(
      (row) => row.transaction_type === group.type && row.status === group.status
    );
    for (let i = 0; i < matching.length; i += pageSize) {
      const batch = matching.slice(i, i + pageSize);
      const query = { ids: batch.map((row) => row.id), wallet_id: walletId };
      const { data } =
        group.type === TransactionType.INVOICE
          ? await deleteInvoices<true>({
              query: { ...query, status: group.status },
              throwOnError: true,
            })
          : await deletePayments<true>({
              query: { ...query, status: group.status },
              throwOnError: true,
            });
      deleted += data;
      // A partial count cannot identify which IDs survived. Refresh before retrying.
      if (data !== batch.length) return deleted;
      completed.push(...batch);
    }
  }
  return deleted;
}

type Props = {
  request: Deletion;
  onClose: VoidFunction;
  onDeleted: (completed: ActivityRow[]) => void;
};

export function AdminTransactionDeletion({ request, onClose, onDeleted }: Props) {
  const { t } = useTranslate();
  const [deleting, setDeleting] = useState(false);
  const { rows, mode, walletId, filtered } = request;
  const cleaning = mode === 'clean';
  const eligible = rows.filter(cleaning ? canCleanTransaction : canDeleteTransaction);
  const skipped = deletionExclusions(rows, t);
  const settled = eligible.filter((row) => row.status === 'Settled').length;
  const invoices = eligible.filter(
    (row) => row.transaction_type === TransactionType.INVOICE
  ).length;
  const wallets = new Set(eligible.map((row) => row.wallet_id)).size;
  const payments = eligible.length - invoices;
  const wallet =
    wallets === 1
      ? [eligible[0].wallet_label, compactId(eligible[0].wallet_id)].filter(Boolean).join(' · ')
      : undefined;

  const handleDelete = async () => {
    if (!eligible.length || deleting) return;
    setDeleting(true);
    const completed: ActivityRow[] = [];
    try {
      const count = await deleteRows(eligible, walletId, completed);
      if (count === eligible.length) {
        toast.success(t('activity_view.deleted', { count }));
      } else {
        toast.warning(t('activity_view.changed', { count, total: eligible.length }));
      }
      onDeleted(completed);
    } catch (error) {
      if (completed.length) {
        toast.error(
          t('activity_view.partial', { count: completed.length, total: eligible.length }),
          {
            description: isErrorResponse(error) ? error.reason : undefined,
          }
        );
        onDeleted(completed);
      } else {
        handleActionError(error);
      }
    } finally {
      setDeleting(false);
      onClose();
    }
  };

  return (
    <ConfirmDialog
      open
      title={
        cleaning
          ? t('activity_view.clean')
          : t('activity_view.delete_title', { count: eligible.length })
      }
      onClose={() => {
        if (!deleting) onClose();
      }}
      content={
        <Stack spacing={2}>
          {mode === 'single' && (
            <Typography variant="subtitle2" sx={{ overflowWrap: 'anywhere' }}>
              {rows[0].description || rows[0].id}
            </Typography>
          )}
          <Stack spacing={1}>
            {invoices > 0 && (
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                {cleaning ? t('activity_view.expired_invoices') : t('invoices')}
                <Label>{invoices}</Label>
              </Stack>
            )}
            {payments > 0 && (
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                {cleaning ? t('activity_view.failed_payments') : t('payments')}
                <Label>{payments}</Label>
              </Stack>
            )}
          </Stack>
          <Stack spacing={0.5} sx={{ overflowWrap: 'anywhere' }}>
            {wallet && eligible[0].account_label && (
              <Typography variant="subtitle2">{eligible[0].account_label}</Typography>
            )}
            <Typography variant="body2">
              {wallet
                ? t('activity_view.wallet_scope', { wallet })
                : t('activity_view.wallet_count', { count: wallets })}
            </Typography>
            {cleaning && (
              <Typography variant="body2">
                {t(
                  filtered || walletId
                    ? 'activity_view.filtered_scope'
                    : 'activity_view.all_wallets'
                )}
              </Typography>
            )}
          </Stack>
          {skipped && <Alert severity="info">{skipped}</Alert>}
          {!!settled && (
            <Alert severity="warning">
              {t('activity_view.settled_warning', { count: settled })}
            </Alert>
          )}
          <Typography variant="body2">{t('activity_view.permanent')}</Typography>
        </Stack>
      }
      action={
        <Button
          color="error"
          variant="contained"
          disabled={!eligible.length}
          loading={deleting}
          onClick={handleDelete}
        >
          {t('delete')} ({eligible.length})
        </Button>
      }
    />
  );
}
