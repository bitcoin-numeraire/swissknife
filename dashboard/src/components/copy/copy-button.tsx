import { useCallback } from 'react';
import { useCopyToClipboard } from 'minimal-shared/hooks';

import { Tooltip, IconButton } from '@mui/material';

import { useTranslate } from 'src/locales';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

type Props = {
  value?: string;
  title?: string;
  size?: 'small' | 'medium';
};

export default function CopyButton({ value, title, size }: Props) {
  const { t } = useTranslate();
  const { copy } = useCopyToClipboard();

  const onCopy = useCallback(
    (text?: string) => {
      if (text) {
        copy(text);
        toast.success(t('copied_to_clipboard'));
      }
    },
    [copy, t]
  );

  return (
    <Tooltip title={title}>
      <IconButton size={size} onClick={() => onCopy(value)}>
        <Iconify icon="eva:copy-fill" width={size === 'small' ? 16 : 20} />
      </IconButton>
    </Tooltip>
  );
}
