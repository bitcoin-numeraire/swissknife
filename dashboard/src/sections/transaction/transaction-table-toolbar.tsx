import type { SelectChangeEvent } from '@mui/material/Select';
import type { IDatePickerControl } from 'src/types/common';
import type { ITransactionTableFilters } from 'src/types/transaction';

import { useCallback } from 'react';
import { useBoolean, usePopover, type UseSetStateReturn } from 'minimal-shared/hooks';

import Stack from '@mui/material/Stack';
import { MenuList } from '@mui/material';
import Button from '@mui/material/Button';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import Checkbox from '@mui/material/Checkbox';
import TextField from '@mui/material/TextField';
import InputLabel from '@mui/material/InputLabel';
import IconButton from '@mui/material/IconButton';
import FormControl from '@mui/material/FormControl';
import OutlinedInput from '@mui/material/OutlinedInput';
import InputAdornment from '@mui/material/InputAdornment';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { formHelperTextClasses } from '@mui/material/FormHelperText';

import { getLedgerLabel } from 'src/utils/transactions';

import { useTranslate } from 'src/locales';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { CustomPopover } from 'src/components/custom-popover';

// ----------------------------------------------------------------------

type Props = {
  admin?: boolean;
  compact?: boolean;
  dateError: boolean;
  onResetPage: () => void;
  filters: UseSetStateReturn<ITransactionTableFilters>;
  invoiceLedgerOptions: string[];
};

export function TransactionTableToolbar({
  admin = false,
  compact = false,
  filters,
  onResetPage,
  dateError,
  invoiceLedgerOptions,
}: Props) {
  const { t } = useTranslate();
  const popover = usePopover();
  const showFilters = useBoolean();
  const methodFilterLabel = t('transaction_details.ledger');

  const handleFilterName = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      onResetPage();
      filters.setState({ name: event.target.value });
    },
    [filters, onResetPage]
  );

  const handleFilterLedger = useCallback(
    (event: SelectChangeEvent<string[]>) => {
      const newValue =
        typeof event.target.value === 'string' ? event.target.value.split(',') : event.target.value;

      onResetPage();
      filters.setState({ ledger: newValue });
    },
    [filters, onResetPage]
  );

  const handleFilterStartDate = useCallback(
    (newValue: IDatePickerControl) => {
      onResetPage();
      filters.setState({ startDate: newValue });
    },
    [filters, onResetPage]
  );

  const handleFilterEndDate = useCallback(
    (newValue: IDatePickerControl) => {
      onResetPage();
      filters.setState({ endDate: newValue });
    },
    [filters, onResetPage]
  );

  return (
    <>
      <Stack
        spacing={2}
        useFlexGap
        direction={{
          xs: 'column',
          md: 'row',
        }}
        sx={{
          p: 2.5,
          pr: admin ? 2.5 : { xs: 2.5, md: 1 },
          alignItems: { xs: 'flex-end', md: 'center' },
        }}
      >
        {(!compact || showFilters.value) && (
          <>
            <FormControl
              sx={{
                flexShrink: 0,
                width: { xs: 1, md: 180 },
              }}
            >
              <InputLabel>{methodFilterLabel}</InputLabel>

              <Select
                multiple
                value={filters.state.ledger}
                onChange={handleFilterLedger}
                input={<OutlinedInput label={methodFilterLabel} />}
                renderValue={(selected) =>
                  selected.map((value) => getLedgerLabel(value, t)).join(', ')
                }
                inputProps={{ id: 'transaction-filter-ledger-select-label' }}
                sx={{ textTransform: 'capitalize' }}
              >
                {invoiceLedgerOptions.map((option) => (
                  <MenuItem key={option} value={option} sx={{ textTransform: 'capitalize' }}>
                    <Checkbox
                      disableRipple
                      size="small"
                      checked={filters.state.ledger.includes(option)}
                    />
                    {getLedgerLabel(option, t)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <DatePicker
              label={t('start_date')}
              value={filters.state.startDate}
              onChange={handleFilterStartDate}
              slotProps={{ textField: { fullWidth: true } }}
              sx={{
                maxWidth: { md: 180 },
              }}
            />

            <DatePicker
              label={t('end_date')}
              value={filters.state.endDate}
              onChange={handleFilterEndDate}
              slotProps={{
                textField: {
                  fullWidth: true,
                  error: dateError,
                  helperText: dateError && t('end_date_error'),
                },
              }}
              sx={{
                maxWidth: { md: 180 },
                [`& .${formHelperTextClasses.root}`]: {
                  position: { md: 'absolute' },
                  bottom: { md: -40 },
                },
              }}
            />
          </>
        )}
        <Stack
          direction="row"
          spacing={1}
          sx={{ width: 1, flexGrow: 1, order: compact ? -1 : undefined, alignItems: 'center' }}
        >
          <TextField
            fullWidth
            value={filters.state.name}
            onChange={handleFilterName}
            placeholder={
              compact
                ? t('activity_view.search_short')
                : admin
                  ? t('activity_view.search')
                  : t('transaction_table_toolbar.search_placeholder')
            }
            slotProps={{
              htmlInput: admin ? { 'aria-label': t('activity_view.search') } : undefined,
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <Iconify icon="eva:search-fill" sx={{ color: 'text.disabled' }} />
                  </InputAdornment>
                ),
              },
            }}
          />

          {compact && (
            <Button
              color="inherit"
              variant={showFilters.value ? 'soft' : 'outlined'}
              onClick={showFilters.onToggle}
              aria-expanded={showFilters.value}
              endIcon={
                <Iconify
                  icon={
                    showFilters.value ? 'eva:arrow-ios-upward-fill' : 'eva:arrow-ios-downward-fill'
                  }
                />
              }
            >
              {t('activity_view.filters')}
            </Button>
          )}
          {!admin && (
            <IconButton onClick={popover.onOpen}>
              <Iconify icon="eva:more-vertical-fill" />
            </IconButton>
          )}
        </Stack>
      </Stack>

      <CustomPopover
        open={popover.open}
        anchorEl={popover.anchorEl}
        onClose={popover.onClose}
        slotProps={{ arrow: { placement: 'right-top' } }}
      >
        <MenuList>
          <MenuItem
            onClick={() => {
              popover.onClose();
              toast.info(t('coming_soon'));
            }}
          >
            <Iconify icon="solar:printer-minimalistic-bold" />
            {t('print')}
          </MenuItem>

          <MenuItem
            onClick={() => {
              popover.onClose();
              toast.info(t('coming_soon'));
            }}
          >
            <Iconify icon="solar:export-bold" />
            {t('export')}
          </MenuItem>
        </MenuList>
      </CustomPopover>
    </>
  );
}
