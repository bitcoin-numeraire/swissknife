import type { ReactNode } from 'react';

import { useState } from 'react';

import { Stack, Drawer, Divider, IconButton, Typography } from '@mui/material';

import { useTranslate } from 'src/locales';

import { Iconify } from 'src/components/iconify';

type Props = {
  title: string;
  subtitle?: string;
  onClose?: VoidFunction;
  children: ReactNode;
};

export function WebhookDrawer({ title, subtitle, onClose, children }: Props) {
  const { t } = useTranslate();
  const [closing, setClosing] = useState(false);
  const dismiss = onClose ? () => setClosing(true) : undefined;
  return (
    <Drawer
      anchor="right"
      open={!closing}
      onClose={dismiss}
      transitionDuration={{ enter: 225, exit: 195 }}
      slotProps={{
        paper: { 'aria-label': title, sx: { width: { xs: 1, sm: 520 }, maxWidth: 1 } },
        // These drawers mount already open. Let Slide finish before clearing the selection.
        transition: { appear: true, onExited: onClose },
      }}
    >
      <Stack
        direction="row"
        sx={{ alignItems: 'center', justifyContent: 'space-between', px: 3, py: 2 }}
      >
        <Stack sx={{ minWidth: 0 }}>
          <Typography variant="h6" noWrap>
            {title}
          </Typography>
          {subtitle && (
            <Typography variant="caption" color="text.secondary">
              {subtitle}
            </Typography>
          )}
        </Stack>
        {dismiss && (
          <IconButton onClick={dismiss} aria-label={t('close')}>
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
