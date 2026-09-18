import type { Wallet, WebhookSubscription } from 'src/lib/swissknife';

import { z as zod } from 'zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';

import {
  Alert,
  Stack,
  Button,
  Checkbox,
  MenuItem,
  TextField,
  InputAdornment,
  FormControlLabel,
} from '@mui/material';

import { handleActionError } from 'src/utils/errors';

import { useTranslate } from 'src/locales';
import { ClientEventType } from 'src/lib/swissknife';
import { useAccountContext } from 'src/contexts/account';
import { addWebhook, changeWebhook } from 'src/actions/webhooks';
import { zCreateWebhookSubscriptionRequest } from 'src/lib/swissknife/zod.gen';

import { toast } from 'src/components/snackbar';
import { CopyButton } from 'src/components/copy';
import { Form, Field } from 'src/components/hook-form';

import { WebhookDrawer } from './webhook-drawer';
import { walletLabel, useWebhookDirectory } from './use-webhook-directory';

export function SecretDrawer({ secret, onClose }: { secret: string; onClose: VoidFunction }) {
  const { t } = useTranslate();
  const [saved, setSaved] = useState(false);
  return (
    <WebhookDrawer title={t('webhook.secret_title')} onClose={saved ? onClose : undefined}>
      <Alert severity="warning">{t('webhook.secret_once')}</Alert>
      <TextField
        label={t('webhook.signing_secret')}
        value={secret}
        slotProps={{
          input: {
            readOnly: true,
            endAdornment: (
              <InputAdornment position="end">
                <CopyButton value={secret} />
              </InputAdornment>
            ),
          },
        }}
      />
      <FormControlLabel
        control={<Checkbox checked={saved} onChange={(_, checked) => setSaved(checked)} />}
        label={t('webhook.saved_secret')}
      />
      <Button variant="contained" disabled={!saved} onClick={onClose}>
        {t('done')}
      </Button>
    </WebhookDrawer>
  );
}

function WalletOptions({
  wallets,
  accountName,
}: {
  wallets: Wallet[];
  accountName?: (id: string) => string;
}) {
  const { t } = useTranslate();
  return (
    <Field.Select name="wallet_id" label={t('webhook.wallet')}>
      {wallets.map((wallet) => (
        <MenuItem
          key={wallet.id}
          value={wallet.id}
          sx={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}
        >
          {walletLabel(wallet)}
          {accountName && ` · ${accountName(wallet.account_id)}`}
        </MenuItem>
      ))}
    </Field.Select>
  );
}

type Props = {
  isAdmin: boolean;
  subscription?: WebhookSubscription;
  targetId?: string;
  onClose: VoidFunction;
  onCreated?: (id: string, walletId: string) => void;
};

export function WebhookForm({ isAdmin, subscription, targetId, onClose, onCreated }: Props) {
  const { t } = useTranslate();
  const { activeWalletId } = useAccountContext();
  const { wallets, walletName, accountName, canReadWallets, walletsLoading, walletsError } =
    useWebhookDirectory(isAdmin);
  const [secret, setSecret] = useState<string>();
  const [created, setCreated] = useState<{ id: string; walletId: string }>();
  const writeOnly = !!targetId && !subscription;
  const editing = !!subscription || !!targetId;
  const schema = zCreateWebhookSubscriptionRequest.extend({
    wallet_id: editing ? zod.string().optional() : zod.uuid(t('webhook.wallet_required')),
    url: zod.string().refine((value) => {
      if (writeOnly && !value) return true;
      try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password && !url.hash;
      } catch {
        return false;
      }
    }, t('webhook.https_required')),
    event_types: writeOnly
      ? zod.array(zod.enum(ClientEventType))
      : zod.array(zod.enum(ClientEventType)).min(1, t('webhook.events_required')),
  });
  const methods = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      wallet_id: subscription?.wallet_id ?? (isAdmin ? '' : (activeWalletId ?? '')),
      url: subscription?.url ?? '',
      event_types: subscription?.event_types ?? [],
    },
  });
  const submit = methods.handleSubmit(async (values) => {
    try {
      if (subscription || targetId) {
        await changeWebhook(isAdmin, subscription ?? { id: targetId!, wallet_id: '' }, {
          url: values.url || undefined,
          event_types: values.event_types.length ? values.event_types : undefined,
        });
        toast.success(t('webhook.updated'));
        onClose();
        return;
      }
      const data = await addWebhook(isAdmin, values.wallet_id ?? '', {
        url: values.url,
        event_types: values.event_types,
      });
      setCreated({ id: data.id, walletId: data.wallet_id });
      setSecret(data.signing_secret);
    } catch (error) {
      handleActionError(error);
    }
  });
  if (secret)
    return (
      <SecretDrawer
        secret={secret}
        onClose={() => {
          setSecret(undefined);
          onClose();
          if (created) onCreated?.(created.id, created.walletId);
        }}
      />
    );
  return (
    <WebhookDrawer
      title={t(editing ? 'webhook.edit' : 'webhook.create')}
      onClose={methods.formState.isSubmitting ? undefined : onClose}
    >
      <Form methods={methods} onSubmit={submit}>
        <Stack spacing={3}>
          {writeOnly && <Alert severity="info">{t('webhook.write_only_edit')}</Alert>}
          {!editing &&
            (isAdmin && (!canReadWallets || walletsError) ? (
              <>
                {walletsError && <Alert severity="warning">{t('webhook.wallet_load_error')}</Alert>}
                <Field.Text
                  name="wallet_id"
                  label={t('webhook.wallet_id')}
                  helperText={t('webhook.wallet_id_help')}
                />
              </>
            ) : walletsLoading ? (
              <Alert severity="info">{t('loading')}</Alert>
            ) : (
              <WalletOptions wallets={wallets} accountName={isAdmin ? accountName : undefined} />
            ))}
          {subscription && (
            <Alert severity="info">
              {t('webhook.wallet')}: {walletName(subscription.wallet_id)}
            </Alert>
          )}
          <Field.Text
            name="url"
            label={t('webhook.destination')}
            placeholder="https://example.com/webhooks"
            helperText={t('webhook.destination_help')}
          />
          <Field.MultiCheckbox
            name="event_types"
            label={t('webhook.events')}
            options={Object.values(ClientEventType).map((value) => ({ value, label: value }))}
          />
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            <Button onClick={onClose} disabled={methods.formState.isSubmitting}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              variant="contained"
              loading={methods.formState.isSubmitting}
              disabled={writeOnly && !methods.watch('url') && !methods.watch('event_types').length}
            >
              {t(editing ? 'save' : 'webhook.create')}
            </Button>
          </Stack>
        </Stack>
      </Form>
    </WebhookDrawer>
  );
}
