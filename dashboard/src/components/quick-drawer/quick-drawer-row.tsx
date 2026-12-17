import type { ReactNode } from 'react';

import { useCopyToClipboard } from 'minimal-shared/hooks';

import Stack from '@mui/material/Stack';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';

import { useTranslate } from 'src/locales';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

export function QuickDrawerRow({
  label,
  value,
  mono,
}: {
  label: string;
  value?: ReactNode;
  mono?: boolean;
}) {
  if (!value) return null;

  return (
    <Stack
      direction="row"
      spacing={1.5}
      sx={{ justifyContent: 'space-between', alignItems: 'center', minWidth: 0 }}
    >
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography
        component="span"
        variant="body2"
        sx={{
          maxWidth: '68%',
          textAlign: 'right',
          wordBreak: 'break-word',
          fontFamily: mono ? 'monospace' : undefined,
        }}
      >
        {value}
      </Typography>
    </Stack>
  );
}

export function QuickDrawerCopyRow({
  label,
  value,
  copyValue,
  copyLabel,
}: {
  label: string;
  value: string;
  copyValue: string;
  copyLabel: string;
}) {
  const { t } = useTranslate();
  const { copy } = useCopyToClipboard();

  const handleCopy = async () => {
    if (await copy(copyValue)) {
      toast.success(t('copied_to_clipboard'));
    }
  };

  return (
    <ButtonBase
      type="button"
      title={copyLabel}
      aria-label={copyLabel}
      onClick={handleCopy}
      sx={[
        (theme) => ({
          py: 0.5,
          gap: 1.5,
          width: 1,
          display: 'flex',
          minWidth: 0,
          borderRadius: 0.75,
          textAlign: 'left',
          alignItems: 'center',
          justifyContent: 'space-between',
          transition: theme.transitions.create('background-color'),
          '&:hover': {
            bgcolor: 'action.hover',
          },
        }),
      ]}
    >
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', minWidth: 0 }}>
        <Typography
          variant="body2"
          sx={{ typography: 'caption', fontFamily: 'monospace', color: 'text.primary' }}
          noWrap
        >
          {value}
        </Typography>
        <Iconify icon="eva:copy-fill" width={16} sx={{ flexShrink: 0, color: 'text.disabled' }} />
      </Stack>
    </ButtonBase>
  );
}
