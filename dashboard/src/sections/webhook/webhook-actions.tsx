import type { WebhookSubscription } from 'src/lib/swissknife';

import { useState } from 'react';
import { usePopover } from 'minimal-shared/hooks';

import { Alert, Stack, Button, Divider, MenuList, MenuItem, IconButton } from '@mui/material';

import { handleActionError } from 'src/utils/errors';

import { useTranslate } from 'src/locales';
import { testWebhook, changeWebhook, removeWebhook, rotateWebhook } from 'src/actions/webhooks';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { CustomPopover } from 'src/components/custom-popover';

import { WebhookDrawer } from './webhook-drawer';
import { WebhookForm, SecretDrawer } from './webhook-form';

type Props = {
  isAdmin: boolean;
  subscription: WebhookSubscription;
  onDeleted: VoidFunction;
  onQueued: (id: string) => void;
};

export function WebhookActions({ isAdmin, subscription, onDeleted, onQueued }: Props) {
  const { t } = useTranslate();
  const popover = usePopover();
  const [action, setAction] = useState<'delete' | 'rotate' | 'disable' | 'enable' | 'test'>();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string>();
  const perform = async () => {
    setBusy(true);
    try {
      if (action === 'delete') {
        await removeWebhook(isAdmin, subscription);
        onDeleted();
      }
      if (action === 'rotate') setSecret(await rotateWebhook(isAdmin, subscription));
      if (action === 'disable' || action === 'enable')
        await changeWebhook(isAdmin, subscription, { active: action === 'enable' });
      if (action === 'test') {
        const delivery = await testWebhook(isAdmin, subscription);
        toast.success(t('webhook.queued'));
        onQueued(delivery.id);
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
          disabled={!subscription.active}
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
          <MenuItem
            onClick={() => {
              popover.onClose();
              setAction(subscription.active ? 'disable' : 'enable');
            }}
          >
            <Iconify
              icon={subscription.active ? 'solar:pause-circle-bold' : 'solar:check-circle-bold'}
            />
            {t(subscription.active ? 'webhook.disable' : 'webhook.enable')}
          </MenuItem>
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
      {editing && (
        <WebhookForm
          isAdmin={isAdmin}
          subscription={subscription}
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
