'use client';

import type { LabelColor } from 'src/components/label';
import type { Invoice, Payment } from 'src/lib/swissknife';
import type { ActivityRow, ITransaction } from 'src/types/transaction';

import Box from '@mui/material/Box';
import Grid from '@mui/material/Grid';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Drawer from '@mui/material/Drawer';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';

import { fDateTime } from 'src/utils/format-time';
import { compactBitcoinAddress } from 'src/utils/bitcoin-request';
import { txidFromOutpoint, bitcoinTransactionExplorerUrl } from 'src/utils/bitcoin-explorer';
import { getLedgerLabel, transactionNetwork, transactionWalletName } from 'src/utils/transactions';

import { useTranslate } from 'src/locales';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { SatsWithIcon } from 'src/components/bitcoin';
import { QuickDrawerRow, QuickDrawerCopyRow } from 'src/components/quick-drawer/quick-drawer-row';

import { TransactionType } from 'src/types/transaction';

// ----------------------------------------------------------------------

const drawerSx = {
  width: { xs: 1, sm: 520 },
  maxWidth: 1,
};

type TransactionQuickDrawerProps = {
  row: ITransaction | null;
  title?: string;
  detailHref?: string;
  canDelete?: boolean;
  onDeleteRow?: VoidFunction;
  admin?: boolean;
  owner?: ActivityRow['owner'];
  onClose: VoidFunction;
};

function txAmount(tx: ITransaction) {
  return (tx.amount_msat || 0) + (tx.fee_msat || 0);
}

function isOpenAmountRequest(tx: ITransaction) {
  return (
    tx.transaction_type === TransactionType.INVOICE && tx.status === 'Pending' && !tx.amount_msat
  );
}

function txDirection(tx: ITransaction) {
  return tx.transaction_type === TransactionType.INVOICE ? 'in' : 'out';
}

function statusColor(status: string): LabelColor {
  if (status === 'Settled') return 'success';
  if (status === 'Failed' || status === 'Expired') return 'error';
  return 'warning';
}

function txDisplayTitle(tx: ITransaction, t: (key: string) => string) {
  if (tx.description) return tx.description;

  if (tx.transaction_type === TransactionType.INVOICE) {
    if (isOpenAmountRequest(tx)) return t('wallet_view.open_amount_request');
    if (tx.status === 'Pending') return t('wallet_view.payment_request');
    if (tx.status === 'Expired') return t('wallet_view.request_expired');
    return t('wallet_view.payment_received');
  }

  if (tx.status === 'Pending') return t('wallet_view.payment_pending');
  if (tx.status === 'Failed') return t('wallet_view.payment_failed');
  return t('wallet_view.payment_sent');
}

function compactIdentifier(value: string) {
  if (value.length <= 18) return value;

  return `${value.slice(0, 8)}...${value.slice(-6)}`;
}

export function TransactionQuickDrawer({
  row,
  title,
  detailHref,
  canDelete = false,
  admin = false,
  owner,
  onDeleteRow,
  onClose,
}: TransactionQuickDrawerProps) {
  const { t } = useTranslate();

  if (!row) {
    return (
      <Drawer
        anchor="right"
        open={false}
        onClose={onClose}
        transitionDuration={{ enter: 225, exit: 195 }}
        ModalProps={{ keepMounted: true }}
        slotProps={{ paper: { sx: drawerSx } }}
      />
    );
  }

  const asset = owner?.wallet.asset;
  const direction = txDirection(row);
  const isIncoming = direction === 'in';
  const invoice = row.transaction_type === TransactionType.INVOICE ? (row as Invoice) : null;
  const payment = row.transaction_type === TransactionType.PAYMENT ? (row as Payment) : null;
  const invoiceOutpoint = invoice?.bitcoin_output?.outpoint;
  const methodLabel = getLedgerLabel(row.ledger, t);
  const feeAmount = row.fee_msat || 0;
  const amountOnly = row.amount_msat || 0;
  const totalAmount = txAmount(row);
  const isOpenAmount = isOpenAmountRequest(row);
  const invoiceBolt11 = invoice?.ln_invoice?.bolt11;
  const bitcoinDestination =
    payment?.internal?.btc_address || payment?.bitcoin?.address || invoice?.bitcoin_output?.address;
  const destination =
    payment?.lightning?.ln_address ||
    payment?.internal?.ln_address ||
    bitcoinDestination ||
    payment?.bitcoin?.txid ||
    invoiceBolt11;
  let destinationLabel = destination;
  if (destination && destination === bitcoinDestination) {
    destinationLabel = compactBitcoinAddress(destination);
  }
  if (destination && destination === invoiceBolt11) {
    destinationLabel = compactIdentifier(destination);
  }
  const explorerUrl = bitcoinTransactionExplorerUrl(
    payment?.bitcoin?.txid || txidFromOutpoint(invoiceOutpoint)
  );

  return (
    <Drawer
      anchor="right"
      open={!!row}
      onClose={onClose}
      transitionDuration={{ enter: 225, exit: 195 }}
      ModalProps={{ keepMounted: true }}
      slotProps={{ paper: { sx: drawerSx } }}
    >
      <Box>
        <Stack
          direction="row"
          spacing={2}
          sx={{ alignItems: 'center', justifyContent: 'space-between', px: 3, py: 2 }}
        >
          <Stack sx={{ minWidth: 0 }}>
            <Typography variant="h6" sx={{ overflowWrap: 'anywhere' }}>
              {title || txDisplayTitle(row, t)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {isIncoming ? t('wallet_view.direction_in') : t('wallet_view.direction_out')} ·{' '}
              {methodLabel}
            </Typography>
          </Stack>

          <IconButton onClick={onClose} aria-label={t('close')}>
            <Iconify icon="mingcute:close-line" />
          </IconButton>
        </Stack>

        <Divider />

        <Stack spacing={3} sx={{ p: 3 }}>
          <Box
            sx={[
              (theme) => ({
                p: 2,
                borderRadius: 1,
                bgcolor: 'background.neutral',
                border: `1px solid ${theme.vars.palette.divider}`,
              }),
            ]}
          >
            <Stack spacing={1.5}>
              <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                <Label color={isIncoming ? 'success' : 'warning'}>
                  {isIncoming ? t('wallet_view.direction_in') : t('wallet_view.direction_out')}
                </Label>
                <Label variant="soft" color={statusColor(row.status)}>
                  {t(`transaction_details.${row.status.toLowerCase()}`, {
                    defaultValue: row.status,
                  })}
                </Label>
              </Stack>

              {isOpenAmount ? (
                <Typography variant="h4">{t('wallet_view.open_amount')}</Typography>
              ) : (
                <SatsWithIcon amountMSats={totalAmount} variant="h4" sx={{ fontWeight: 400 }} />
              )}
            </Stack>
          </Box>

          <Grid container spacing={{ xs: 1, sm: 1.5 }}>
            <Grid size={{ xs: 4 }}>
              <QuickDrawerMetric
                label={t('wallet_view.amount')}
                amountMSats={isOpenAmount ? undefined : amountOnly}
                value={isOpenAmount ? t('wallet_view.open_amount') : undefined}
              />
            </Grid>
            <Grid size={{ xs: 4 }}>
              <QuickDrawerMetric
                label={t('wallet_view.fee')}
                amountMSats={feeAmount}
                showMillisatsTooltip
              />
            </Grid>
            <Grid size={{ xs: 4 }}>
              <QuickDrawerMetric
                label={t('wallet_view.total')}
                amountMSats={isOpenAmount ? undefined : totalAmount}
                value={isOpenAmount ? t('wallet_view.open_amount') : undefined}
              />
            </Grid>
          </Grid>

          <Stack spacing={1.5}>
            {admin && (
              <>
                {owner && (
                  <>
                    <QuickDrawerRow
                      label={t('activity_view.account')}
                      value={owner.account.display_name || owner.account.identity?.subject}
                    />
                    <QuickDrawerCopyRow
                      label={t('accounts_view.account_id')}
                      value={compactIdentifier(owner.account.id)}
                      copyValue={owner.account.id}
                      copyLabel={t('activity_view.copy_account_id')}
                    />
                  </>
                )}
                <QuickDrawerRow label={t('wallet')} value={transactionWalletName(owner?.wallet)} />
                <QuickDrawerCopyRow
                  label={t('transaction_details.wallet_id')}
                  value={compactIdentifier(row.wallet_id)}
                  copyValue={row.wallet_id}
                  copyLabel={t('wallets_view.copy_wallet_id')}
                />
                {asset && (
                  <QuickDrawerRow
                    label={t('accounts_view.network')}
                    value={transactionNetwork(asset)}
                  />
                )}
              </>
            )}
            <QuickDrawerRow label={t('wallet_view.rail')} value={methodLabel} />
            <QuickDrawerRow label={t('wallet_view.created')} value={fDateTime(row.created_at)} />
            {invoice?.ln_invoice?.expires_at && (
              <QuickDrawerRow
                label={t('transaction_list.expires')}
                value={fDateTime(invoice.ln_invoice.expires_at)}
              />
            )}
            <QuickDrawerRow
              label={t('wallet_view.settled')}
              value={row.payment_time ? fDateTime(row.payment_time) : t('wallet_view.not_settled')}
            />
            {destination && (
              <QuickDrawerCopyRow
                label={t('wallet_view.destination')}
                value={destinationLabel || destination}
                copyValue={destination}
                copyLabel={t('transaction_actions.copy_destination')}
              />
            )}
            <QuickDrawerCopyRow
              label={t('wallet_view.transaction_id')}
              value={compactIdentifier(row.id)}
              copyValue={row.id}
              copyLabel={t('activity_view.copy_transaction_id')}
            />
          </Stack>

          {explorerUrl && (
            <Button
              component="a"
              href={explorerUrl}
              target="_blank"
              rel="noopener noreferrer"
              color="inherit"
              variant="outlined"
              startIcon={<Iconify icon="solar:map-arrow-right-bold" />}
            >
              {t('transaction_actions.open_explorer')}
            </Button>
          )}

          {detailHref && (
            <Button
              href={detailHref}
              color="inherit"
              variant="outlined"
              startIcon={<Iconify icon="solar:bill-list-bold-duotone" />}
            >
              {t('wallet_view.open_details')}
            </Button>
          )}

          {canDelete && onDeleteRow && (
            <Button
              color="error"
              variant="outlined"
              onClick={onDeleteRow}
              startIcon={<Iconify icon="solar:trash-bin-trash-bold" />}
            >
              {t('delete')}
            </Button>
          )}
        </Stack>
      </Box>
    </Drawer>
  );
}

function QuickDrawerMetric({
  label,
  amountMSats,
  value,
  showMillisatsTooltip = false,
}: {
  label: string;
  amountMSats?: number;
  value?: string;
  showMillisatsTooltip?: boolean;
}) {
  return (
    <Box
      sx={[
        (theme) => ({
          p: 1.5,
          height: 1,
          borderRadius: 1,
          bgcolor: 'background.neutral',
          border: `1px solid ${theme.vars.palette.divider}`,
        }),
      ]}
    >
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      {value ? (
        <Typography variant="subtitle2">{value}</Typography>
      ) : (
        <SatsWithIcon
          amountMSats={amountMSats ?? 0}
          variant="subtitle2"
          showMillisatsTooltip={showMillisatsTooltip}
        />
      )}
    </Box>
  );
}
