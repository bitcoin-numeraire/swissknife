import type { WebhookSubscription } from 'src/lib/swissknife';

import { useState } from 'react';
import { usePopover } from 'minimal-shared/hooks';

import {
  Alert,
  Stack,
  Button,
  Divider,
  MenuList,
  MenuItem,
  TextField,
  Typography,
  IconButton,
} from '@mui/material';

import { handleActionError } from 'src/utils/errors';

import { useTranslate } from 'src/locales';
import {
  testWebhook,
  changeWebhook,
  removeWebhook,
  rotateWebhook,
  retryDelivery,
} from 'src/actions/webhooks';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { CustomPopover } from 'src/components/custom-popover';

import { WebhookDrawer } from './webhook-drawer';
import { WebhookForm, SecretDrawer } from './webhook-form';

type Props = {
  isAdmin: boolean;
  subscription?: WebhookSubscription;
  id?: string;
  onDeleted: VoidFunction;
  onQueued?: (id: string) => void;
};

export function WebhookActions({ isAdmin, subscription, id, onDeleted, onQueued }: Props) {
  const { t } = useTranslate();
  const popover = usePopover();
  const [action, setAction] = useState<
    'delete' | 'rotate' | 'disable' | 'enable' | 'test' | 'retry'
  >();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string>();
  const [deliveryId, setDeliveryId] = useState('');
  const target = { id: subscription?.id ?? id!, wallet_id: subscription?.wallet_id ?? '' };
  const perform = async () => {
    setBusy(true);
    try {
      if (action === 'delete') {
        await removeWebhook(isAdmin, target);
        onDeleted();
      }
      if (action === 'rotate') setSecret(await rotateWebhook(isAdmin, target));
      if (action === 'disable' || action === 'enable')
        await changeWebhook(isAdmin, target, { active: action === 'enable' });
      if (action === 'test' || action === 'retry') {
        const delivery =
          action === 'test'
            ? await testWebhook(isAdmin, target)
            : await retryDelivery(isAdmin, target, deliveryId);
        toast.success(t('webhook.queued'));
        onQueued?.(delivery.id);
      } else if (action !== 'rotate') toast.success(t('webhook.updated'));
      setAction(undefined);
    } catch (error) {
      handleActionError(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
        <Button
          variant="outlined"
          onClick={() => setEditing(true)}
          startIcon={<Iconify icon="solar:pen-2-bold-duotone" />}
          aria-label={t('webhook.edit')}
        >
          {t('edit')}
        </Button>
        <Button
          variant="contained"
          color="inherit"
          startIcon={<Iconify icon="iconamoon:send-fill" />}
          onClick={() => setAction('test')}
          disabled={subscription?.active === false}
        >
          {t('webhook.send_test')}
        </Button>
        <IconButton
          sx={{ ml: 'auto' }}
          onClick={popover.onOpen}
          aria-label={t('developers.actions')}
          aria-haspopup="menu"
          aria-expanded={popover.open}
        >
          <Iconify icon="eva:more-vertical-fill" />
        </IconButton>
      </Stack>
      <CustomPopover open={popover.open} anchorEl={popover.anchorEl} onClose={popover.onClose}>
        <MenuList autoFocusItem={popover.open}>
          {subscription?.active !== false && (
            <MenuItem
              onClick={() => {
                popover.onClose();
                setAction('disable');
              }}
            >
              <Iconify icon="solar:pause-circle-bold" />
              {t('webhook.disable')}
            </MenuItem>
          )}
          {!subscription?.active && (
            <MenuItem
              onClick={() => {
                popover.onClose();
                setAction('enable');
              }}
            >
              <Iconify icon="solar:check-circle-bold" />
              {t('webhook.enable')}
            </MenuItem>
          )}
          <MenuItem
            onClick={() => {
              popover.onClose();
              setAction('rotate');
            }}
          >
            <Iconify icon="solar:restart-bold" />
            {t('webhook.rotate')}
          </MenuItem>
          <Divider sx={{ borderStyle: 'dashed' }} />
          <MenuItem
            onClick={() => {
              popover.onClose();
              setAction('delete');
            }}
            sx={{ color: 'error.main' }}
          >
            <Iconify icon="solar:trash-bin-trash-bold" />
            {t('delete')}
          </MenuItem>
        </MenuList>
      </CustomPopover>
      {!subscription && (
        <Stack spacing={1.5}>
          <Typography variant="subtitle2">{t('webhook.retry_known')}</Typography>
          <TextField
            label={t('webhook.delivery_id')}
            value={deliveryId}
            onChange={(event) => setDeliveryId(event.target.value)}
          />
          <Button
            disabled={!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(deliveryId)}
            onClick={() => setAction('retry')}
          >
            {t('webhook.retry')}
          </Button>
        </Stack>
      )}
      {editing && (
        <WebhookForm
          isAdmin={isAdmin}
          subscription={subscription}
          targetId={subscription ? undefined : id}
          onClose={() => setEditing(false)}
        />
      )}
      {secret && <SecretDrawer secret={secret} onClose={() => setSecret(undefined)} />}
      {action && (
        <WebhookDrawer
          title={t(`webhook.confirm_${action}_title`)}
          onClose={busy ? undefined : () => setAction(undefined)}
        >
          <Alert severity={action === 'delete' ? 'warning' : 'info'}>
            {t(`webhook.confirm_${action}`)}
          </Alert>
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            <Button disabled={busy} onClick={() => setAction(undefined)}>
              {t('cancel')}
            </Button>
            <Button
              variant="contained"
              color={action === 'delete' ? 'error' : 'primary'}
              loading={busy}
              onClick={perform}
            >
              {t('confirm')}
            </Button>
          </Stack>
        </WebhookDrawer>
      )}
    </>
  );
}
