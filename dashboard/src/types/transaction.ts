import type { IDatePickerControl } from './common';
import type { Wallet, Account, Invoice, Payment } from 'src/lib/swissknife';

export type ITransaction =
  | (Payment & { transaction_type?: TransactionType })
  | (Invoice & { transaction_type?: TransactionType });

export type ActivityRow = ITransaction & {
  row_key: string;
  direction: 'in' | 'out';
  detail_page_href: string;
  amount_total_msat: number;
  description_label: string;
  account_label: string;
  wallet_label: string;
  owner?: { account: Account; wallet: Wallet };
};

export enum TransactionType {
  INVOICE = 'INVOICE',
  PAYMENT = 'PAYMENT',
}

export type ITransactionTableFilters = {
  name: string;
  ledger: string[];
  status: string;
  startDate: IDatePickerControl;
  endDate: IDatePickerControl;
};
