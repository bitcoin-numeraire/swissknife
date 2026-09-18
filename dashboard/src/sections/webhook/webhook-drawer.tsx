import type { ReactNode } from 'react';

import { Stack, Drawer, Divider, IconButton, Typography } from '@mui/material';

import { useTranslate } from 'src/locales';

import { Iconify } from 'src/components/iconify';

type Props = {
  title: string;
  onClose?: VoidFunction;
  children: ReactNode;
};

export function WebhookDrawer({ title, onClose, children }: Props) {
  const { t } = useTranslate();
  return (
    <Drawer
      anchor="right"
      open
      onClose={onClose}
      slotProps={{ paper: { 'aria-label': title, sx: { width: { xs: 1, sm: 520 }, maxWidth: 1 } } }}
    >
      <Stack
        direction="row"
        sx={{ alignItems: 'center', justifyContent: 'space-between', px: 3, py: 2 }}
      >
        <Typography variant="h6">{title}</Typography>
        {onClose && (
          <IconButton onClick={onClose} aria-label={t('close')}>
            <Iconify icon="mingcute:close-line" />
          </IconButton>
        )}
      </Stack>
      <Divider />
      <Stack spacing={3} sx={{ p: 3, overflowY: 'auto', '& > *': { flexShrink: 0 } }}>
        {children}
      </Stack>
    </Drawer>
  );
}
