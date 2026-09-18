'use client';

import type { IApiKeyTableFilters } from 'src/types/apikey';
import type { ApiKey, ListApiKeysResponse } from 'src/lib/swissknife';

import { useCallback } from 'react';
import { useBoolean, useSetState } from 'minimal-shared/hooks';

import Card from '@mui/material/Card';
import Table from '@mui/material/Table';
import Button from '@mui/material/Button';
import Tooltip from '@mui/material/Tooltip';
import TableBody from '@mui/material/TableBody';
import IconButton from '@mui/material/IconButton';
import TableContainer from '@mui/material/TableContainer';

import { handleActionError } from 'src/utils/errors';
import { fIsAfter, fIsBetween } from 'src/utils/format-time';

import { useTranslate } from 'src/locales';
import { refreshApiKeys } from 'src/actions/api-key';
import { revokeApiKey, revokeApiKeys } from 'src/lib/swissknife';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { ConfirmDialog } from 'src/components/custom-dialog';
import {
  useTable,
  emptyRows,
  TableNoData,
  getComparator,
  TableEmptyRows,
  TableHeadCustom,
  TableSelectedAction,
  TablePaginationCustom,
} from 'src/components/table';

import { ApiKeyTableRow } from './api-key-table-row';
import { ApiKeyTableToolbar } from './api-key-table-toolbar';
import { ApiKeyTableFiltersResult } from './api-key-table-filters-result';

// ----------------------------------------------------------------------

type Props = {
  data: ListApiKeysResponse;
  tableHead: TableHeadProps[];
  canWrite: boolean;
};

type TableHeadProps = { id: string; label?: string };

export function ApiKeyList({ data: tableData, tableHead, canWrite }: Props) {
  const { t } = useTranslate();
  const table = useTable({ defaultOrderBy: 'created_at', defaultRowsPerPage: 25 });
  const confirm = useBoolean();
  const isDeleting = useBoolean();

  const filters = useSetState<IApiKeyTableFilters>({
    name: '',
    startDate: null,
    endDate: null,
  });

  const dateError = fIsAfter(filters.state.startDate, filters.state.endDate);

  const dataFiltered = applyFilter({
    inputData: tableData,
    comparator: (a, b) => {
      const value = (key: ApiKey) => {
        const field = key[table.orderBy as keyof ApiKey];
        return field instanceof Date
          ? field.getTime()
          : Array.isArray(field)
            ? field.length
            : (field ?? '');
      };
      return getComparator(table.order, 'value')({ value: value(a) }, { value: value(b) });
    },
    filters: filters.state,
    dateError,
  });

  const dataInPage = dataFiltered.slice(
    table.page * table.rowsPerPage,
    table.page * table.rowsPerPage + table.rowsPerPage
  );
  const denseHeight = table.dense ? 56 : 56 + 20;
  const canReset = !!filters.state.name || (!!filters.state.startDate && !!filters.state.endDate);
  const notFound = !dataFiltered.length;

  const resetFiltersPage = () => {
    table.setSelected([]);
    table.onResetPage();
  };

  const filteredIds = new Set(dataFiltered.map((key) => key.id));
  const selected = table.selected.filter((id) => filteredIds.has(id));

  const handleDeleteRow = useCallback(
    async (id: string) => {
      if (!canWrite) return;

      try {
        await revokeApiKey<true>({ throwOnError: true, path: { id } });

        toast.success(t('api_key_list.delete_success'));
        void refreshApiKeys();
        table.onUpdatePageDeleteRow(dataInPage.length);
      } catch (error) {
        handleActionError(error);
      }
    },
    [canWrite, dataInPage.length, table, t]
  );

  const handleDeleteRows = useCallback(async () => {
    if (!canWrite || !selected.length) return;

    try {
      const { data } = await revokeApiKeys<true>({ throwOnError: true, query: { ids: selected } });

      toast.success(t('api_key_list.delete_multiple_success', { count: data }));
      void refreshApiKeys();
      table.onUpdatePageDeleteRows(dataInPage.length, dataFiltered.length);
    } catch (error) {
      handleActionError(error);
    }
  }, [canWrite, dataFiltered.length, dataInPage.length, selected, table, t]);

  return (
    <>
      <Card>
        <ApiKeyTableToolbar
          filters={filters}
          onResetPage={resetFiltersPage}
          dateError={dateError}
        />

        {canReset && (
          <ApiKeyTableFiltersResult
            filters={filters}
            onResetPage={resetFiltersPage}
            totalResults={dataFiltered.length}
            sx={{ p: 2.5, pt: 0 }}
          />
        )}

        <TableContainer sx={{ position: 'relative', overflow: 'unset' }}>
          {canWrite && (
            <TableSelectedAction
              dense={table.dense}
              numSelected={selected.length}
              rowCount={dataFiltered.length}
              onSelectAllRows={(checked) => {
                table.onSelectAllRows(
                  checked,
                  dataFiltered.map((row) => row.id)
                );
              }}
              action={
                <Tooltip title={t('delete')}>
                  <IconButton color="primary" onClick={confirm.onTrue}>
                    <Iconify icon="solar:trash-bin-trash-bold" />
                  </IconButton>
                </Tooltip>
              }
            />
          )}

          <Scrollbar>
            <Table size={table.dense ? 'small' : 'medium'} sx={{ minWidth: 800 }}>
              <TableHeadCustom
                order={table.order}
                orderBy={table.orderBy}
                headCells={tableHead}
                rowCount={dataFiltered.length}
                numSelected={selected.length}
                onSort={table.onSort}
                onSelectAllRows={
                  canWrite
                    ? (checked) =>
                        table.onSelectAllRows(
                          checked,
                          dataFiltered.map((row) => row.id)
                        )
                    : undefined
                }
              />

              <TableBody>
                {dataInPage.map((row) => (
                  <ApiKeyTableRow
                    key={row.id}
                    row={row}
                    canWrite={canWrite}
                    selected={table.selected.includes(row.id)}
                    onSelectRow={() => table.onSelectRow(row.id)}
                    onDeleteRow={() => handleDeleteRow(row.id)}
                  />
                ))}

                <TableEmptyRows
                  height={denseHeight}
                  emptyRows={emptyRows(table.page, table.rowsPerPage, dataFiltered.length)}
                />

                <TableNoData notFound={notFound} />
              </TableBody>
            </Table>
          </Scrollbar>
        </TableContainer>

        <TablePaginationCustom
          count={dataFiltered.length}
          page={table.page}
          rowsPerPage={table.rowsPerPage}
          onPageChange={table.onChangePage}
          onRowsPerPageChange={table.onChangeRowsPerPage}
          dense={table.dense}
          onChangeDense={table.onChangeDense}
        />
      </Card>

      <ConfirmDialog
        open={confirm.value}
        onClose={confirm.onFalse}
        title={t('confirm_delete_title')}
        content={t('confirm_delete_content', { count: selected.length })}
        action={
          <Button
            variant="contained"
            color="error"
            onClick={async () => {
              isDeleting.onTrue();
              await handleDeleteRows();
              confirm.onFalse();
              isDeleting.onFalse();
            }}
            loading={isDeleting.value}
          >
            {t('delete')}
          </Button>
        }
      />
    </>
  );
}

// ----------------------------------------------------------------------

function applyFilter({
  inputData,
  comparator,
  filters,
  dateError,
}: {
  inputData: ApiKey[];
  comparator: (a: ApiKey, b: ApiKey) => number;
  filters: IApiKeyTableFilters;
  dateError: boolean;
}) {
  const { name, startDate, endDate } = filters;

  const stabilizedThis = inputData.map((el, index) => [el, index] as const);

  stabilizedThis.sort((a, b) => {
    const order = comparator(a[0], b[0]);
    if (order !== 0) return order;
    return a[1] - b[1];
  });

  inputData = stabilizedThis.map((el) => el[0]);

  if (name) {
    inputData = inputData.filter(
      (apiKey) =>
        apiKey.account_id.toLowerCase().indexOf(name.toLowerCase()) !== -1 ||
        apiKey.id.toLowerCase().indexOf(name.toLowerCase()) !== -1 ||
        apiKey.name.toLowerCase().indexOf(name.toLowerCase()) !== -1
    );
  }

  if (!dateError) {
    if (startDate && endDate) {
      inputData = inputData.filter((key) => fIsBetween(key.created_at, startDate, endDate));
    }
  }

  return inputData;
}
