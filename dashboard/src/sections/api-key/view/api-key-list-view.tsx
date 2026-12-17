'use client';

import { useState } from 'react';

import { Stack, Button, Typography } from '@mui/material';

import { useTranslate } from 'src/locales';
import { useListAccountApiKeys } from 'src/actions/account-wallet';
import { refreshApiKeys, useListApiKeys } from 'src/actions/api-key';

import { ErrorView } from 'src/components/error';
import { CreateApiKeyDrawer } from 'src/components/api-key';

import { ApiKeyList } from '../api-key-list';
import { SettingsApiKey } from '../../settings/settings-api-key';

type Props = { isAdmin: boolean; canWrite: boolean };

export function ApiKeysPanel({ isAdmin, canWrite }: Props) {
  return isAdmin ? <InstanceApiKeysPanel canWrite={canWrite} /> : <MyApiKeysPanel />;
}

function MyApiKeysPanel() {
  const { apiKeys, apiKeysLoading, apiKeysError } = useListAccountApiKeys();
  return !apiKeys ? (
    <ErrorView errors={[apiKeysError]} isLoading={[apiKeysLoading]} data={[apiKeys]} />
  ) : (
    <SettingsApiKey apiKeys={apiKeys} />
  );
}

function InstanceApiKeysPanel({ canWrite }: Omit<Props, 'isAdmin'>) {
  const { t } = useTranslate();
  const [creating, setCreating] = useState(false);
  return (
    <Stack spacing={3}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="h5">{t('api_key_list.instance_title')}</Typography>
        {canWrite && (
          <Button variant="contained" onClick={() => setCreating(true)}>
            {t('new')}
          </Button>
        )}
      </Stack>
      <InstanceApiKeysList canWrite={canWrite} />
      {canWrite && creating && (
        <CreateApiKeyDrawer
          title={t('settings_api_key.new_dialog_title')}
          open
          onClose={() => setCreating(false)}
          onSuccess={() => {
            void refreshApiKeys();
          }}
          isAdmin
        />
      )}
    </Stack>
  );
}

function InstanceApiKeysList({ canWrite }: { canWrite: boolean }) {
  const { t } = useTranslate();
  const { apiKeys, apiKeysLoading, apiKeysError } = useListApiKeys();
  if (!apiKeys)
    return <ErrorView errors={[apiKeysError]} isLoading={[apiKeysLoading]} data={[apiKeys]} />;
  return (
    <ApiKeyList
      data={apiKeys}
      canWrite={canWrite}
      tableHead={[
        { id: 'account_id', label: t('api_key_list.account') },
        { id: 'name', label: t('api_key_list.name') },
        { id: 'description', label: t('api_key_list.description') },
        { id: 'permissions', label: t('api_key_list.scopes') },
        { id: 'created_at', label: t('api_key_list.created') },
        { id: 'expires_at', label: t('api_key_list.expires') },
        { id: '' },
      ]}
    />
  );
}
