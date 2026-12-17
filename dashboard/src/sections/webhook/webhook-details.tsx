import type { ReactNode } from 'react';
import type { WebhookTarget } from 'src/actions/webhooks';
import type { WebhookDelivery, WebhookSubscription } from 'src/lib/swissknife';

import { useState } from 'react';

import {
  Box,
  Card,
  Link,
  Alert,
  Stack,
  Table,
  Button,
  Divider,
  MenuItem,
  Skeleton,
  TableRow,
  Accordion,
  TableBody,
  TableCell,
  TextField,
  Typography,
  useMediaQuery,
  AccordionDetails,
  AccordionSummary,
} from '@mui/material';

import { paths } from 'src/routes/paths';
import { RouterLink } from 'src/routes/components';
import { useRouter, useSearchParams } from 'src/routes/hooks';

import { fDateTime } from 'src/utils/format-time';
import { compactId } from 'src/utils/format-string';
import { handleActionError } from 'src/utils/errors';

import { useTranslate } from 'src/locales';
import { useAccountContext } from 'src/contexts/account';
import { Permission, WebhookDeliveryStatus } from 'src/lib/swissknife';
import {
  useWebhook,
  retryDelivery,
  useWebhookDelivery,
  useWebhookDeliveries,
} from 'src/actions/webhooks';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { CopyButton } from 'src/components/copy';
import { ErrorView } from 'src/components/error';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { TableNoData, TableHeadCustom, TablePaginationCustom } from 'src/components/table';
import { QuickDrawerRow, QuickDrawerCopyRow } from 'src/components/quick-drawer/quick-drawer-row';

import { useHasPermissions } from 'src/auth/hooks';

import { webhookHref } from './webhook-utils';
import { WebhookDrawer } from './webhook-drawer';
import { WebhookActions } from './webhook-actions';
import { DeliveryState } from './webhook-delivery-state';
import { useWebhookDirectory } from './use-webhook-directory';
import { WebhookEventName, WebhookEventLabel } from './webhook-event-label';

export function canRetryDelivery(delivery: WebhookDelivery, active: boolean) {
  return (
    active &&
    delivery.status !== WebhookDeliveryStatus.PENDING &&
    !delivery.in_flight &&
    delivery.attempt_count < delivery.max_attempts
  );
}

type Props = {
  isAdmin: boolean;
  id: string;
  walletId?: string;
  canWrite: boolean;
  onDeleted: VoidFunction;
};

export function WebhookDetails({ isAdmin, id, walletId, canWrite, onDeleted }: Props) {
  const { t } = useTranslate();
  const { data: subscription, error, isLoading } = useWebhook(isAdmin, id, walletId);
  const { accountName, walletName, canReadAccounts, canReadWallets } = useWebhookDirectory(isAdmin);
  const params = useSearchParams();
  const [selected, setSelected] = useState(params.get('delivery') ?? undefined);

  // Commit the drawer change immediately, even when Next batches URL updates.
  const selectDelivery = (delivery?: string) => {
    setSelected(delivery);
    const url = new URL(window.location.href);
    if (delivery) url.searchParams.set('delivery', delivery);
    else url.searchParams.delete('delivery');
    window.history.replaceState(null, '', url);
  };

  return (
    <Stack spacing={3}>
      {!subscription || error ? (
        <ErrorView errors={[error]} isLoading={[isLoading]} data={[subscription]} />
      ) : (
        <>
          <Card>
            <Stack spacing={2} sx={{ px: 2.5, py: 2 }}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
                <Box
                  sx={{
                    display: { xs: 'none', sm: 'grid' },
                    placeItems: 'center',
                    width: 44,
                    height: 44,
                    flexShrink: 0,
                    borderRadius: 1.5,
                    bgcolor: 'background.neutral',
                    color: 'text.secondary',
                  }}
                >
                  <Iconify icon="solar:link-round-angle-bold-duotone" width={24} />
                </Box>
                <Stack sx={{ flex: 1, minWidth: 0 }}>
                  <Stack
                    direction="row"
                    sx={{ alignItems: 'center', gap: 1, justifyContent: 'space-between' }}
                  >
                    <Typography variant="h6" sx={{ overflowWrap: 'anywhere' }}>
                      {subscription.url}
                    </Typography>
                    <Label color={subscription.active ? 'success' : 'default'}>
                      {t(subscription.active ? 'webhook.enabled' : 'webhook.disabled')}
                    </Label>
                  </Stack>
                  <Stack
                    direction="row"
                    sx={{
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      columnGap: 1.5,
                      color: 'text.secondary',
                    }}
                  >
                    <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
                      <Typography variant="caption">{t('webhook.webhook_id')}</Typography>
                      <Typography variant="caption" sx={{ fontFamily: 'monospace' }}>
                        {compactId(subscription.id)}
                      </Typography>
                      <CopyButton
                        size="small"
                        value={subscription.id}
                        title={t('webhook.copy_id', { label: t('webhook.webhook_id') })}
                      />
                    </Stack>
                    <Typography variant="caption">
                      {t('webhook.created')} {fDateTime(subscription.created_at)}
                    </Typography>
                    {subscription.updated_at && (
                      <Typography variant="caption">
                        {t('webhook.updated_at')} {fDateTime(subscription.updated_at)}
                      </Typography>
                    )}
                  </Stack>
                </Stack>
              </Stack>
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(3, minmax(0, 1fr))' },
                  gap: { xs: 0.75, sm: 1.5 },
                }}
              >
                <OwnerField
                  label={t('webhook.account')}
                  idLabel={t('webhook.account_id')}
                  value={subscription.account_id}
                  name={accountName(subscription.account_id)}
                  href={canReadAccounts ? paths.admin.account(subscription.account_id) : undefined}
                />
                <OwnerField
                  label={t('webhook.wallet')}
                  idLabel={t('webhook.wallet_id')}
                  value={subscription.wallet_id}
                  name={walletName(subscription.wallet_id)}
                  href={canReadWallets ? paths.admin.wallet(subscription.wallet_id) : undefined}
                />
                <SubscriptionField label={t('webhook.events')}>
                  <Stack
                    direction="row"
                    sx={{
                      gap: 0.5,
                      flexWrap: 'wrap',
                      justifyContent: { xs: 'flex-end', sm: 'flex-start' },
                    }}
                  >
                    {subscription.event_types.map((event) => (
                      <WebhookEventLabel key={event} event={event} />
                    ))}
                  </Stack>
                </SubscriptionField>
              </Box>
            </Stack>
            {canWrite && (
              <>
                <Divider />
                <Box sx={{ px: 2.5, py: 1.5 }}>
                  <WebhookActions
                    isAdmin={isAdmin}
                    subscription={subscription}
                    onDeleted={onDeleted}
                    onQueued={selectDelivery}
                  />
                </Box>
              </>
            )}
          </Card>
          <DeliveryList
            isAdmin={isAdmin}
            subscription={subscription}
            canWrite={canWrite}
            selected={selected}
            selectDelivery={selectDelivery}
          />
          <WebhookGuide />
        </>
      )}
    </Stack>
  );
}

function SubscriptionField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Stack
      direction={{ xs: 'row', sm: 'column' }}
      sx={{
        alignItems: { xs: 'center', sm: 'flex-start' },
        justifyContent: { xs: 'space-between', sm: 'flex-start' },
        gap: { xs: 1.5, sm: 0.5 },
      }}
    >
      <Typography variant="caption" sx={{ color: 'text.secondary', flexShrink: 0 }}>
        {label}
      </Typography>
      {children}
    </Stack>
  );
}

function OwnerField({
  label,
  idLabel,
  value,
  name,
  href,
}: {
  label: string;
  idLabel: string;
  value: string;
  name: string;
  href?: string;
}) {
  const { t } = useTranslate();
  return (
    <SubscriptionField label={label}>
      <Stack
        direction="row"
        sx={{ alignItems: 'center', minWidth: 0, gap: 0.25, mr: { xs: -0.5, sm: 0 } }}
      >
        {href ? (
          <Link
            component={RouterLink}
            color="inherit"
            href={href}
            variant="subtitle2"
            sx={{ overflowWrap: 'anywhere' }}
          >
            {name}
          </Link>
        ) : (
          <Typography variant="subtitle2" sx={{ overflowWrap: 'anywhere' }}>
            {name}
          </Typography>
        )}
        <CopyButton size="small" value={value} title={t('webhook.copy_id', { label: idLabel })} />
      </Stack>
    </SubscriptionField>
  );
}

function DeliveryList({
  isAdmin,
  subscription,
  canWrite,
  selected,
  selectDelivery,
}: {
  isAdmin: boolean;
  subscription: WebhookSubscription;
  canWrite: boolean;
  selected?: string;
  selectDelivery: (id?: string) => void;
}) {
  const { t } = useTranslate();
  const params = useSearchParams();
  const router = useRouter();
  const compact = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const page = Math.max(0, Number(params.get('delivery_page')) || 0);
  const rows = 10;
  const status = Object.values(WebhookDeliveryStatus).find(
    (value) => value === params.get('delivery_status')
  );
  const { data, error, isLoading } = useWebhookDeliveries(isAdmin, subscription, {
    limit: rows + 1,
    offset: page * rows,
    status,
  });
  const change = (values: Record<string, string | undefined>) =>
    router.replace(webhookHref(params, values), { scroll: false });
  return (
    <>
      <Card>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          sx={{ px: 2.5, py: 2, justifyContent: 'space-between', alignItems: { sm: 'center' } }}
        >
          <Stack spacing={0.5}>
            <Typography variant="h6">{t('webhook.deliveries')}</Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {t('webhook.history_help')}
            </Typography>
          </Stack>
          <TextField
            select
            size="small"
            label={t('webhook.delivery_status')}
            value={status ?? ''}
            onChange={(event) =>
              change({ delivery_status: event.target.value, delivery_page: undefined })
            }
            sx={{ minWidth: 150 }}
          >
            <MenuItem value="">{t('all')}</MenuItem>
            {Object.values(WebhookDeliveryStatus).map((value) => (
              <MenuItem key={value} value={value}>
                {t(`webhook.status_${value}`)}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
        {isLoading || error ? (
          <ErrorView errors={[error]} isLoading={[isLoading]} />
        ) : (
          <>
            <Scrollbar>
              <Table
                sx={{
                  minWidth: { sm: 540 },
                  '& .MuiTableCell-root': { px: { xs: 2, sm: 1.5, md: 2 } },
                }}
              >
                <TableHeadCustom
                  headCells={[
                    { id: 'event', label: t('webhook.event') },
                    { id: 'status', label: t('webhook.delivery_status') },
                    { id: 'attempts', label: t('webhook.attempts') },
                    { id: 'response', label: t('webhook.response') },
                    { id: 'created', label: t('webhook.created') },
                  ].slice(0, compact ? 2 : undefined)}
                />
                <TableBody>
                  {data?.slice(0, rows).map((delivery) => (
                    <TableRow key={delivery.id} hover>
                      <TableCell>
                        <Link
                          component={RouterLink}
                          color="inherit"
                          href={webhookHref(params, { delivery: delivery.id })}
                          onNavigate={(event) => {
                            event.preventDefault();
                            selectDelivery(delivery.id);
                          }}
                          title={delivery.event_type}
                          variant="subtitle2"
                          sx={{ display: 'block', py: 0.5 }}
                        >
                          <WebhookEventName event={delivery.event_type} />
                        </Link>
                        {compact && (
                          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            {fDateTime(delivery.created_at)}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        <DeliveryState status={delivery.status} />
                        {compact && (
                          <Typography
                            variant="caption"
                            sx={{ display: 'block', mt: 0.5, color: 'text.secondary' }}
                          >
                            {t('webhook.attempt_count', {
                              count: delivery.attempt_count,
                              max: delivery.max_attempts,
                            })}
                            {delivery.response_status != null &&
                              ` · HTTP ${delivery.response_status}`}
                          </Typography>
                        )}
                      </TableCell>
                      {!compact && (
                        <>
                          <TableCell>
                            {delivery.attempt_count} / {delivery.max_attempts}
                          </TableCell>
                          <TableCell>{delivery.response_status ?? '—'}</TableCell>
                          <TableCell>{fDateTime(delivery.created_at)}</TableCell>
                        </>
                      )}
                    </TableRow>
                  ))}
                  <TableNoData notFound={!data?.length} />
                </TableBody>
              </Table>
            </Scrollbar>
            <TablePaginationCustom
              count={data && data.length > rows ? -1 : page * rows + (data?.length ?? 0)}
              page={page}
              rowsPerPage={rows}
              rowsPerPageOptions={[rows]}
              onPageChange={(_, value) => change({ delivery_page: String(value) })}
            />
          </>
        )}
      </Card>
      {selected && (
        <DeliveryDetails
          key={selected}
          isAdmin={isAdmin}
          target={subscription}
          deliveryId={selected}
          preview={data?.find((delivery) => delivery.id === selected)}
          canWrite={canWrite}
          active={subscription.active}
          onClose={() => selectDelivery()}
        />
      )}
    </>
  );
}

function DeliveryDetails({
  isAdmin,
  target,
  deliveryId,
  preview,
  canWrite,
  active,
  onClose,
}: {
  isAdmin: boolean;
  target: WebhookTarget;
  deliveryId: string;
  preview?: WebhookDelivery;
  canWrite: boolean;
  active: boolean;
  onClose: VoidFunction;
}) {
  const { t } = useTranslate();
  const canReadTransactions = useHasPermissions(Permission.READ_TRANSACTION);
  const { selectWallet } = useAccountContext();
  const router = useRouter();
  const { data: details, error, isLoading } = useWebhookDelivery(isAdmin, target, deliveryId);
  const data = details ?? preview;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    try {
      await retryDelivery(isAdmin, target, deliveryId);
      setConfirm(false);
      toast.success(t('webhook.queued'));
    } catch (failure) {
      handleActionError(failure);
    } finally {
      setBusy(false);
    }
  };
  const openResource = async () => {
    if (!data?.resource_id) return;
    const invoice = data.event_type.startsWith('invoice.');
    try {
      if (!isAdmin) await selectWallet(target.wallet_id);
      router.push(
        isAdmin
          ? invoice
            ? paths.admin.transactionInvoiceDetail(data.resource_id)
            : paths.admin.transactionPaymentDetail(data.resource_id)
          : invoice
            ? paths.wallet.invoice(data.resource_id)
            : paths.wallet.payment(data.resource_id)
      );
    } catch (failure) {
      handleActionError(failure);
    }
  };
  return (
    <WebhookDrawer
      title={t('webhook.delivery_details')}
      subtitle={data?.event_type}
      onClose={busy ? undefined : onClose}
    >
      {!data || error ? (
        <ErrorView errors={[error]} isLoading={[isLoading]} data={[data]} />
      ) : (
        <Stack spacing={3}>
          <Stack
            spacing={1.5}
            sx={(theme) => ({
              p: 2,
              borderRadius: 1,
              bgcolor: 'background.neutral',
              border: `1px solid ${theme.vars.palette.divider}`,
            })}
          >
            <Stack
              direction="row"
              sx={{
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 1,
              }}
            >
              <DeliveryState status={data.status} />
              {data.in_flight && <Label color="info">{t('webhook.in_flight')}</Label>}
              <Typography variant="body2" color="text.secondary">
                {t('webhook.attempt_count', { count: data.attempt_count, max: data.max_attempts })}
              </Typography>
            </Stack>
            <Typography variant="h4">
              <WebhookEventName event={data.event_type} />
            </Typography>
          </Stack>
          <Stack spacing={1.5}>
            <QuickDrawerRow
              label={t('webhook.response')}
              value={data.response_status?.toString() ?? '—'}
            />
            <QuickDrawerRow label={t('webhook.created')} value={fDateTime(data.created_at)} />
            {data.updated_at && (
              <QuickDrawerRow label={t('webhook.updated_at')} value={fDateTime(data.updated_at)} />
            )}
            {data.delivered_at && (
              <QuickDrawerRow
                label={t('webhook.delivered_at')}
                value={fDateTime(data.delivered_at)}
              />
            )}
            {data.next_attempt_at && (
              <QuickDrawerRow
                label={t('webhook.next_attempt')}
                value={fDateTime(data.next_attempt_at)}
              />
            )}
            <QuickDrawerCopyRow
              label={t('webhook.delivery_id')}
              value={compactId(data.id)}
              copyValue={data.id}
              copyLabel={t('webhook.copy_id', { label: t('webhook.delivery_id') })}
            />
            <QuickDrawerCopyRow
              label={t('webhook.event_id')}
              value={compactId(data.event_id)}
              copyValue={data.event_id}
              copyLabel={t('webhook.copy_id', { label: t('webhook.event_id') })}
            />
          </Stack>
          {data.last_error && (
            <Alert severity="warning" sx={{ overflowWrap: 'anywhere' }}>
              {data.last_error}
            </Alert>
          )}
          {data.resource_id && (!isAdmin || canReadTransactions) && (
            <Button
              onClick={openResource}
              variant="outlined"
              color="inherit"
              startIcon={<Iconify icon="solar:bill-list-bold-duotone" />}
            >
              {t('webhook.related_transaction')}
            </Button>
          )}
          {details ? (
            <Stack spacing={1}>
              <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
                <Typography variant="subtitle2">{t('webhook.payload')}</Typography>
                <CopyButton
                  size="small"
                  title={t('copy')}
                  value={JSON.stringify(details.payload, null, 2)}
                />
              </Stack>
              <TextField
                multiline
                minRows={6}
                maxRows={16}
                value={JSON.stringify(details.payload, null, 2)}
                slotProps={{
                  input: { readOnly: true, sx: { fontFamily: 'monospace', fontSize: 13 } },
                  htmlInput: { 'aria-label': t('webhook.payload') },
                }}
              />
            </Stack>
          ) : (
            <Skeleton variant="rounded" height={160} />
          )}
          {details &&
            canWrite &&
            (confirm ? (
              <Stack spacing={1.5}>
                <Typography variant="subtitle2">{t('webhook.confirm_retry_title')}</Typography>
                <Alert severity="info">{t('webhook.confirm_retry')}</Alert>
                <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                  <Button onClick={() => setConfirm(false)} disabled={busy}>
                    {t('cancel')}
                  </Button>
                  <Button
                    variant="contained"
                    loading={busy}
                    disabled={!canRetryDelivery(data, active)}
                    onClick={retry}
                  >
                    {t('confirm')}
                  </Button>
                </Stack>
              </Stack>
            ) : (
              <>
                <Button
                  variant="outlined"
                  disabled={!canRetryDelivery(data, active)}
                  onClick={() => setConfirm(true)}
                >
                  {t(
                    data.status === WebhookDeliveryStatus.DELIVERED
                      ? 'webhook.redeliver'
                      : 'webhook.retry'
                  )}
                </Button>
                <Typography variant="caption" color="text.secondary">
                  {t('webhook.retry_help')}
                </Typography>
              </>
            ))}
        </Stack>
      )}
    </WebhookDrawer>
  );
}

const verificationExample = `import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyWebhook(rawBody, headers, secret) {
  const timestamp = headers['x-swissknife-timestamp'];
  const signature = headers['x-swissknife-signature'];
  if (!/^\\d+$/.test(timestamp ?? '') || typeof signature !== 'string') return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const digest = createHmac('sha256', Buffer.from(secret, 'base64url'))
    .update(timestamp + '.').update(rawBody).digest('hex');
  const expected = Buffer.from('v1=' + digest);
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}`;

function WebhookGuide() {
  const { t } = useTranslate();
  return (
    <Accordion>
      <AccordionSummary expandIcon={<Iconify icon="eva:arrow-ios-downward-fill" />}>
        <Typography variant="subtitle1">{t('webhook.integration_guide')}</Typography>
      </AccordionSummary>
      <AccordionDetails>
        <Stack spacing={2}>
          <Typography variant="body2">{t('webhook.verify_help')}</Typography>
          <Box sx={{ position: 'relative' }}>
            <Box sx={{ textAlign: 'right' }}>
              <CopyButton value={verificationExample} />
            </Box>
            <Typography
              component="pre"
              variant="body2"
              sx={{
                fontFamily: 'monospace',
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
                p: 2,
                bgcolor: 'background.neutral',
                borderRadius: 1,
              }}
            >
              {verificationExample}
            </Typography>
          </Box>
          <Typography variant="body2">{t('webhook.delivery_contract')}</Typography>
          <Typography variant="body2">{t('webhook.test_contract')}</Typography>
          <Typography variant="body2">{t('webhook.retention_contract')}</Typography>
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
}
